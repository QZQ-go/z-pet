//! Dev server 看门狗（仅 dev 构建启用）：监控 vite dev server 可达性。
//!
//! `tauri dev` 的进程链意外终结（Ctrl+C 清理不彻底、终端被关闭）时，
//! z-pet 本体可能作为孤儿进程继续存活：主窗口页面早已加载完成仍然
//! 正常，而后开的控制台 / 聊天子窗口必须重新请求 devUrl，加载失败即
//! 整窗空白，且页面 JS 未执行、诊断无法上报（2026-09-28 排障取证：
//! 孤儿实例 + devUrl 端口无监听 + renderer 诊断事件断流）。
//!
//! 看门狗按探测周期对 devUrl 做 TCP 连通检查；持续不可达达到阈值后
//! 写入诊断事件并自动退出，消除"桌宠看似存活"的误导状态。孤儿进程
//! （Unix 下 PPID==1）使用更短阈值；vite 因配置变更自动重启的短暂
//! 不可达窗口由默认宽阈值容纳，不会误退出。

use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

const DEFAULT_PROBE_INTERVAL: Duration = Duration::from_secs(5);
const DEFAULT_ORPHAN_EXIT_AFTER: Duration = Duration::from_secs(10);
const DEFAULT_EXIT_AFTER: Duration = Duration::from_secs(30);
const PROBE_CONNECT_TIMEOUT: Duration = Duration::from_secs(2);

/// 阈值支持环境变量覆盖，便于实机验证时缩短等待或紧急逃生。
fn env_duration_ms(name: &str, default: Duration) -> Duration {
    std::env::var(name)
        .ok()
        .and_then(|raw| raw.parse::<u64>().ok())
        .map(Duration::from_millis)
        .unwrap_or(default)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct WatchdogPolicy {
    pub(crate) probe_interval: Duration,
    pub(crate) orphan_exit_after: Duration,
    pub(crate) exit_after: Duration,
}

impl Default for WatchdogPolicy {
    fn default() -> Self {
        Self {
            probe_interval: DEFAULT_PROBE_INTERVAL,
            orphan_exit_after: DEFAULT_ORPHAN_EXIT_AFTER,
            exit_after: DEFAULT_EXIT_AFTER,
        }
    }
}

impl WatchdogPolicy {
    fn from_env() -> Self {
        Self {
            probe_interval: env_duration_ms(
                "ZPET_DEV_WATCHDOG_PROBE_INTERVAL_MS",
                DEFAULT_PROBE_INTERVAL,
            ),
            orphan_exit_after: env_duration_ms(
                "ZPET_DEV_WATCHDOG_ORPHAN_EXIT_AFTER_MS",
                DEFAULT_ORPHAN_EXIT_AFTER,
            ),
            exit_after: env_duration_ms("ZPET_DEV_WATCHDOG_EXIT_AFTER_MS", DEFAULT_EXIT_AFTER),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WatchdogDecision {
    Continue,
    Exit,
}

/// 探测结果到退出决策的纯状态机，与线程和系统时钟解耦以便测试。
#[derive(Debug)]
pub(crate) struct WatchdogState {
    policy: WatchdogPolicy,
    unreachable_since: Option<Instant>,
}

impl WatchdogState {
    pub(crate) fn new(policy: WatchdogPolicy) -> Self {
        Self {
            policy,
            unreachable_since: None,
        }
    }

    pub(crate) fn exit_threshold(&self, orphan: bool) -> Duration {
        if orphan {
            self.policy.orphan_exit_after
        } else {
            self.policy.exit_after
        }
    }

    pub(crate) fn unreachable_duration(&self, now: Instant) -> Option<Duration> {
        self.unreachable_since
            .map(|started| now.duration_since(started))
    }

    pub(crate) fn on_probe(
        &mut self,
        reachable: bool,
        orphan: bool,
        now: Instant,
    ) -> WatchdogDecision {
        if reachable {
            self.unreachable_since = None;
            return WatchdogDecision::Continue;
        }
        let started = *self.unreachable_since.get_or_insert(now);
        if now.duration_since(started) >= self.exit_threshold(orphan) {
            WatchdogDecision::Exit
        } else {
            WatchdogDecision::Continue
        }
    }
}

pub(crate) fn probe_tcp_endpoint(host: &str, port: u16) -> bool {
    let Ok(addresses) = (host, port).to_socket_addrs() else {
        return false;
    };
    for address in addresses {
        if TcpStream::connect_timeout(&address, PROBE_CONNECT_TIMEOUT).is_ok() {
            return true;
        }
    }
    false
}

/// 孤儿判定只作辅助信号：是否退出仍以 devUrl 持续不可达为准，因此
/// 宿主链死亡但 vite 仍存活的实例不会被误杀。
#[cfg(unix)]
pub(crate) fn is_orphaned_process() -> bool {
    (unsafe { libc::getppid() }) == 1
}

#[cfg(not(unix))]
pub(crate) fn is_orphaned_process() -> bool {
    // Windows 上暂无轻量的父进程查询，统一走默认宽阈值。
    false
}

/// dev 构建且 devUrl 指向 http(s) 时启动看门狗线程；其余场景直接返回
/// （生产构建、packaged origin E2E 不受影响）。
pub(crate) fn spawn_for_app<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if !cfg!(dev) {
        return;
    }
    if std::env::var("ZPET_DEV_WATCHDOG_DISABLED").as_deref() == Ok("1") {
        eprintln!("z-pet dev server watchdog: disabled via ZPET_DEV_WATCHDOG_DISABLED");
        return;
    }
    let Some(dev_url) = app.config().build.dev_url.clone() else {
        eprintln!("z-pet dev server watchdog: skipped, embedded config has no dev_url");
        return;
    };
    if !matches!(dev_url.scheme(), "http" | "https") {
        eprintln!(
            "z-pet dev server watchdog: skipped, dev_url scheme is {}",
            dev_url.scheme()
        );
        return;
    }
    let Some(host) = dev_url.host_str().map(str::to_string) else {
        eprintln!("z-pet dev server watchdog: skipped, dev_url has no host");
        return;
    };
    let Some(port) = dev_url.port_or_known_default() else {
        eprintln!("z-pet dev server watchdog: skipped, dev_url has no port");
        return;
    };

    let policy = WatchdogPolicy::from_env();
    eprintln!(
        "z-pet dev server watchdog: probing {host}:{port} every {}ms (exit after {}ms, {}ms when orphaned)",
        policy.probe_interval.as_millis(),
        policy.exit_after.as_millis(),
        policy.orphan_exit_after.as_millis()
    );
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("dev-server-watchdog".into())
        .spawn(move || run_watchdog_loop(app, host, port, policy));
    if let Err(error) = spawned {
        eprintln!("Failed to spawn dev server watchdog: {error}");
    }
}

fn run_watchdog_loop<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    host: String,
    port: u16,
    policy: WatchdogPolicy,
) {
    let mut state = WatchdogState::new(policy);
    let target = format!("{host}:{port}");
    loop {
        std::thread::sleep(policy.probe_interval);
        let reachable = probe_tcp_endpoint(&host, port);
        let orphan = !reachable && is_orphaned_process();
        let now = Instant::now();
        if state.on_probe(reachable, orphan, now) != WatchdogDecision::Exit {
            continue;
        }

        let unreachable_for_ms = state
            .unreachable_duration(now)
            .map(|duration| duration.as_millis())
            .unwrap_or_default();
        let threshold = state.exit_threshold(orphan);
        eprintln!(
            "z-pet dev server watchdog: {target} unreachable for {unreachable_for_ms}ms \
             (threshold {}ms, orphan={orphan}); exiting dev instance",
            threshold.as_millis()
        );
        crate::commands::diagnostics::append_native_diagnostic_event_with_payload(
            "dev-server-watchdog",
            "warn",
            "dev server unreachable; exiting dev instance",
            Some(&format!("devUrl probe target {target} unreachable")),
            Some(serde_json::json!({
                "probeTarget": target,
                "unreachableForMs": unreachable_for_ms,
                "exitThresholdMs": threshold.as_millis(),
                "orphan": orphan,
            })),
        );
        app.exit(0);
        return;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_policy() -> WatchdogPolicy {
        WatchdogPolicy {
            probe_interval: Duration::from_secs(1),
            orphan_exit_after: Duration::from_secs(10),
            exit_after: Duration::from_secs(30),
        }
    }

    #[test]
    fn continues_while_reachable() {
        let mut state = WatchdogState::new(test_policy());
        let start = Instant::now();
        for offset in [0, 5, 20, 60] {
            let now = start + Duration::from_secs(offset);
            assert_eq!(state.on_probe(true, false, now), WatchdogDecision::Continue);
        }
    }

    #[test]
    fn exits_after_default_threshold_when_not_orphan() {
        let mut state = WatchdogState::new(test_policy());
        let start = Instant::now();
        assert_eq!(
            state.on_probe(false, false, start),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, false, start + Duration::from_secs(29)),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, false, start + Duration::from_secs(30)),
            WatchdogDecision::Exit
        );
    }

    #[test]
    fn orphan_uses_shorter_threshold() {
        let mut state = WatchdogState::new(test_policy());
        let start = Instant::now();
        assert_eq!(
            state.on_probe(false, true, start),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, true, start + Duration::from_secs(9)),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, true, start + Duration::from_secs(10)),
            WatchdogDecision::Exit
        );
    }

    #[test]
    fn orphan_does_not_lower_threshold_once_not_orphan() {
        let mut state = WatchdogState::new(test_policy());
        let start = Instant::now();
        // 宿主链仍在时即使短暂探测失败也按默认宽阈值判定。
        assert_eq!(
            state.on_probe(false, false, start + Duration::from_secs(15)),
            WatchdogDecision::Continue
        );
    }

    #[test]
    fn recovery_resets_unreachable_window() {
        // 模拟 vite 配置变更自动重启：短暂不可达后恢复，再不可达时
        // 计时从头开始，不应在累计意义上触发退出。
        let mut state = WatchdogState::new(test_policy());
        let start = Instant::now();
        assert_eq!(
            state.on_probe(false, false, start),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, false, start + Duration::from_secs(10)),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(true, false, start + Duration::from_secs(12)),
            WatchdogDecision::Continue
        );
        let restart = start + Duration::from_secs(12);
        assert_eq!(
            state.on_probe(false, false, restart),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, false, restart + Duration::from_secs(29)),
            WatchdogDecision::Continue
        );
        assert_eq!(
            state.on_probe(false, false, restart + Duration::from_secs(30)),
            WatchdogDecision::Exit
        );
    }

    #[test]
    fn unreachable_duration_reports_elapsed_since_first_failure() {
        let mut state = WatchdogState::new(test_policy());
        let start = Instant::now();
        state.on_probe(false, false, start);
        assert_eq!(
            state.unreachable_duration(start + Duration::from_secs(7)),
            Some(Duration::from_secs(7))
        );
        state.on_probe(true, false, start + Duration::from_secs(8));
        assert_eq!(
            state.unreachable_duration(start + Duration::from_secs(9)),
            None
        );
    }

    #[test]
    fn probe_tcp_endpoint_detects_listener_and_closed_port() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let port = listener.local_addr().expect("local addr").port();
        assert!(probe_tcp_endpoint("127.0.0.1", port));
        drop(listener);
        assert!(!probe_tcp_endpoint("127.0.0.1", port));
    }

    #[test]
    fn probe_tcp_endpoint_rejects_invalid_host() {
        assert!(!probe_tcp_endpoint("", 1420));
    }

    #[test]
    fn env_duration_ms_parses_override_and_falls_back() {
        let name = "ZPET_TEST_WATCHDOG_DURATION_MS";
        std::env::set_var(name, "1500");
        assert_eq!(
            env_duration_ms(name, Duration::from_secs(5)),
            Duration::from_millis(1500)
        );
        std::env::set_var(name, "not-a-number");
        assert_eq!(
            env_duration_ms(name, Duration::from_secs(5)),
            Duration::from_secs(5)
        );
        std::env::remove_var(name);
        assert_eq!(
            env_duration_ms(name, Duration::from_secs(5)),
            Duration::from_secs(5)
        );
    }
}
