const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const view = new URL(location.href).searchParams.get("view");
const form = document.querySelector("form");
const reply = document.querySelector("pre");
const stop = document.querySelector("#stop");

function assert(condition, error) {
  if (!condition) throw new Error(error);
}
function report(error) {
  void invoke("probe_error", { error: String(error) });
}

async function connect() {
  if (view === "quick") {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void invoke("quick_submit").catch(report);
    }, { once: true });
    form.requestSubmit();
    return;
  }

  form.hidden = true;
  stop.hidden = false;
  let snapshot;
  stop.addEventListener("click", () => {
    void invoke("stop_turn", {
      sessionId: snapshot.sessionId,
      turnId: snapshot.turnId,
      body: reply.textContent,
    }).catch(report);
  }, { once: true });

  await listen("worker-update", ({ payload }) => {
    try {
      assert(payload.pid === snapshot.pid && payload.sessionId === snapshot.sessionId
        && payload.turnId === snapshot.turnId, "Update belongs to a different worker or turn");
      if (payload.type === "text-delta") reply.textContent += payload.delta;
      if (payload.type === "stream-paused") stop.click();
      if (payload.type === "turn-finished") {
        assert(payload.status === "stopped", "Stop did not settle the turn");
        void invoke("confirm_stopped", { body: reply.textContent }).catch(report);
      }
    } catch (error) {
      report(error);
    }
  });

  snapshot = await invoke("attach_turn");
  reply.textContent = snapshot.body;
  assert(reply.textContent === "first fragment", "Reconnected view did not render buffered text");
  await invoke("resume_turn", { body: reply.textContent });
}

void connect().catch(report);
