#[cfg(test)]
use std::net::SocketAddr;
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr},
    sync::Arc,
    time::Duration,
};

use reqwest::{header, redirect, Response, StatusCode, Url};

use super::{PublicTool, WEB_FETCH_TIMEOUT};

const MAX_URL_BYTES: usize = 4096;
const MAX_REDIRECTS: usize = 5;
const MAX_PAGE_BYTES: usize = 512 * 1024;
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;

// Every domain connection gets an explicit address override below. Reject
// fallback lookups if the HTTP stack ever asks for a different name.
struct PinnedDnsOnly;

impl reqwest::dns::Resolve for PinnedDnsOnly {
    fn resolve(&self, _: reqwest::dns::Name) -> reqwest::dns::Resolving {
        Box::pin(async {
            Err(std::io::Error::other("public web connection has no checked address").into())
        })
    }
}

#[derive(Default)]
pub(super) struct PublicNetwork {
    #[cfg(test)]
    pub(super) endpoint: Option<SocketAddr>,
}

pub(crate) fn public_url(value: &str) -> Result<Url, &'static str> {
    if value.is_empty() || value.len() > MAX_URL_BYTES || value.chars().any(char::is_control) {
        return Err("invalid-url");
    }
    let mut url = Url::parse(value).map_err(|_| "invalid-url")?;
    let (Some(host), "https" | "http") = (url.host_str(), url.scheme()) else {
        return Err("invalid-url");
    };
    if !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return Err("invalid-url");
    }
    let authority = host.trim_end_matches('.');
    if let Ok(address) = ip_address(authority) {
        if !public_address(address) {
            return Err("non-public-url");
        }
    } else if !authority.contains('.')
        || [
            ".localhost",
            ".local",
            ".localdomain",
            ".internal",
            ".lan",
            ".home.arpa",
            ".onion",
        ]
        .iter()
        .any(|suffix| authority.ends_with(suffix))
    {
        return Err("non-public-url");
    }
    url.set_fragment(None);
    if url.as_str().len() > MAX_URL_BYTES {
        return Err("invalid-url");
    }
    Ok(url)
}

fn ip_address(host: &str) -> Result<IpAddr, std::net::AddrParseError> {
    host.strip_prefix('[')
        .and_then(|value| value.strip_suffix(']'))
        .unwrap_or(host)
        .parse()
}

fn public_address(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => public_v4(address),
        IpAddr::V6(address) => public_v6(address),
    }
}

fn public_v4(address: Ipv4Addr) -> bool {
    let [a, b, c, _] = address.octets();
    !matches!(
        (a, b, c),
        (0 | 10 | 127 | 224..=255, _, _)
            | (100, 64..=127, _)
            | (169, 254, _)
            | (172, 16..=31, _)
            | (192, 0, 0 | 2)
            | (192, 88, 99)
            | (192, 168, _)
            | (198, 18 | 19, _)
            | (198, 51, 100)
            | (203, 0, 113)
    )
}

fn public_v6(address: Ipv6Addr) -> bool {
    // Require global unicast and reject special-purpose and transition prefixes.
    // This also rejects mapped IPv4, NAT64, multicast, loopback, ULA and link-local.
    let [a, b, _, _, _, _, _, _] = address.segments();
    matches!(a, 0x2000..=0x3fff)
        && !matches!(a, 0x2002 | 0x3fff)
        && !(a == 0x2001 && (b < 0x0200 || b == 0x0db8))
}

fn network_error(error: reqwest::Error) -> &'static str {
    if error.is_timeout() {
        "web-timeout"
    } else {
        "web-unavailable"
    }
}

pub(super) struct Download {
    pub(super) url: Url,
    pub(super) status: u16,
    pub(super) media_type: &'static str,
    pub(super) bytes: Vec<u8>,
    pub(super) truncated: bool,
}

fn response_type(
    headers: &header::HeaderMap,
    tool: PublicTool,
) -> Result<&'static str, &'static str> {
    let mut encoding = headers.get_all(header::CONTENT_ENCODING).iter();
    if encoding.next().is_some_and(|value| {
        !value
            .to_str()
            .is_ok_and(|value| value.trim().eq_ignore_ascii_case("identity"))
    }) || encoding.next().is_some()
    {
        return Err("unsupported-content-encoding");
    }
    let mut types = headers.get_all(header::CONTENT_TYPE).iter();
    let raw = types
        .next()
        .and_then(|value| value.to_str().ok())
        .ok_or("unsupported-content-type")?;
    if types.next().is_some() {
        return Err("unsupported-content-type");
    }
    let mut fields = raw.split(';');
    let media_type = fields.next().unwrap_or("").trim().to_ascii_lowercase();
    if tool == PublicTool::Fetch
        && fields
            .filter_map(|field| field.split_once('='))
            .any(|(name, value)| {
                name.trim().eq_ignore_ascii_case("charset")
                    && !matches!(
                        value.trim().trim_matches('"').to_ascii_lowercase().as_str(),
                        "utf-8" | "utf8" | "us-ascii"
                    )
            })
    {
        return Err("unsupported-charset");
    }
    match (tool, media_type.as_str()) {
        (PublicTool::Fetch, "text/html") => Ok("text/html"),
        (PublicTool::Fetch, "application/xhtml+xml") => Ok("application/xhtml+xml"),
        (PublicTool::Fetch, "text/plain") => Ok("text/plain"),
        (PublicTool::Fetch, "text/markdown") => Ok("text/markdown"),
        (PublicTool::Import, "image/png") => Ok("image/png"),
        (PublicTool::Import, "image/jpeg") => Ok("image/jpeg"),
        (PublicTool::Import, "image/webp") => Ok("image/webp"),
        _ => Err("unsupported-content-type"),
    }
}

impl PublicNetwork {
    async fn request(
        &self,
        url: &Url,
        tool: PublicTool,
        check_policy: impl FnOnce(&Url) -> Result<(), &'static str>,
    ) -> Result<Response, &'static str> {
        let host = url.host_str().ok_or("invalid-url")?;
        let builder = reqwest::Client::builder()
            .no_proxy()
            .no_gzip()
            .no_brotli()
            .no_deflate()
            .no_zstd()
            .dns_resolver(Arc::new(PinnedDnsOnly))
            .redirect(redirect::Policy::none())
            .retry(reqwest::retry::never())
            .connect_timeout(Duration::from_secs(8))
            .timeout(WEB_FETCH_TIMEOUT);
        #[cfg(test)]
        let fixture = self
            .endpoint
            .filter(|_| host == "zpet-fixture.example" && url.scheme() == "http");
        let authorized_url = url;
        #[cfg(test)]
        let fixture_url;
        #[cfg(test)]
        let url = if let Some(endpoint) = fixture {
            fixture_url = {
                let mut url = url.clone();
                url.set_host(Some("127.0.0.1")).unwrap();
                url.set_port(Some(endpoint.port())).unwrap();
                url
            };
            &fixture_url
        } else {
            url
        };
        #[cfg(test)]
        let host = if fixture.is_some() { "127.0.0.1" } else { host };

        let builder = if ip_address(host).is_ok() {
            builder
        } else {
            let port = url.port_or_known_default().ok_or("invalid-url")?;
            let dns_name = format!("{}.", host.trim_end_matches('.'));
            let addresses: Vec<_> = tokio::net::lookup_host((dns_name.as_str(), port))
                .await
                .map_err(|_| "web-dns-failed")?
                .take(65)
                .collect();
            if addresses.is_empty() {
                return Err("web-dns-failed");
            }
            if addresses.len() > 64
                || addresses
                    .iter()
                    .any(|address| !public_address(address.ip()))
            {
                return Err("non-public-url");
            }
            // Connect to the same addresses checked here while preserving TLS
            // verification and the Host header for the original hostname.
            builder.resolve_to_addrs(host, &addresses)
        };
        check_policy(authorized_url)?;
        let accept = match tool {
            PublicTool::Fetch => "text/html, application/xhtml+xml, text/plain, text/markdown",
            PublicTool::Import => "image/png, image/jpeg, image/webp",
        };
        builder
            .build()
            .map_err(network_error)?
            .get(url.clone())
            .header(header::ACCEPT, accept)
            .header(header::ACCEPT_ENCODING, "identity")
            .header(header::USER_AGENT, "Z-Pet public web reader")
            .send()
            .await
            .map_err(network_error)
    }

    pub(super) async fn download(
        &self,
        mut url: Url,
        tool: PublicTool,
        check_policy: impl Fn(&Url) -> Result<(), &'static str>,
    ) -> Result<Download, &'static str> {
        for redirects in 0..=MAX_REDIRECTS {
            check_policy(&url)?;
            let mut response = self.request(&url, tool, &check_policy).await?;
            let status = response.status();
            if matches!(
                status,
                StatusCode::MOVED_PERMANENTLY
                    | StatusCode::FOUND
                    | StatusCode::SEE_OTHER
                    | StatusCode::TEMPORARY_REDIRECT
                    | StatusCode::PERMANENT_REDIRECT
            ) {
                if redirects == MAX_REDIRECTS {
                    return Err("web-redirect-limit");
                }
                let mut locations = response.headers().get_all(header::LOCATION).iter();
                let location = locations
                    .next()
                    .and_then(|header| header.to_str().ok())
                    .filter(|value| value.len() <= MAX_URL_BYTES)
                    .ok_or("invalid-redirect")?;
                if locations.next().is_some() {
                    return Err("invalid-redirect");
                }
                let joined = url.join(location).map_err(|_| "invalid-redirect")?;
                let next_url = public_url(joined.as_str())?;
                if url.scheme() == "https" && next_url.scheme() == "http" {
                    return Err("insecure-redirect");
                }
                url = next_url;
                continue;
            }
            if !status.is_success() || status == StatusCode::PARTIAL_CONTENT {
                return Err("web-http-error");
            }
            let media_type = response_type(response.headers(), tool)?;
            let limit = match tool {
                PublicTool::Fetch => MAX_PAGE_BYTES,
                PublicTool::Import => MAX_IMAGE_BYTES,
            };
            if tool == PublicTool::Import
                && response
                    .content_length()
                    .is_some_and(|length| length > limit as u64)
            {
                return Err("web-response-too-large");
            }
            let (bytes, truncated) = read_body(&mut response, limit).await?;
            if truncated && tool == PublicTool::Import {
                return Err("web-response-too-large");
            }
            if bytes.is_empty() {
                return Err("web-empty-content");
            }
            return Ok(Download {
                url,
                status: status.as_u16(),
                media_type,
                bytes,
                truncated,
            });
        }
        Err("web-redirect-limit")
    }
}

async fn read_body(response: &mut Response, limit: usize) -> Result<(Vec<u8>, bool), &'static str> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network_error)? {
        let available = limit - bytes.len();
        if chunk.len() > available {
            bytes.extend_from_slice(&chunk[..available]);
            return Ok((bytes, true));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok((bytes, false))
}
