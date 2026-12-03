import type { ExplanationContent } from "@/lib/types";
import { extractSignal, formatDuration, type ExplanationContext } from "./facts";

/**
 * Deterministic rule-based explanations so PULSE works reliably even without
 * a Groq API key or when Groq hits rate limits / transient errors.
 */
export function buildRuleBasedExplanation(ctx: ExplanationContext): ExplanationContent {
  const signal = extractSignal(ctx);
  const { status, statusCode, responseTimeMs, errorCode, errorMessage, slowThresholdMs } = signal;
  const incident = ctx.incident;

  // 1. Healthy or pending state (when no ongoing incident and current status is UP or PENDING)
  if (status === "PENDING") {
    return {
      summary: "This website has not completed a monitoring check yet.",
      likelyCause: "The website was recently added or resumed and is waiting for the background worker's next cycle.",
      evidence: ["No completed check records exist for this website yet."],
      recommendedActions: [
        "Confirm the background monitoring worker is running and connected to PostgreSQL.",
        "Use Check Now to queue the website for the next worker tick.",
      ],
      confidence: "high",
    };
  }

  if (status === "UP" && (!incident || incident.status === "RESOLVED")) {
    const latencyStr = responseTimeMs !== null ? `${responseTimeMs.toLocaleString("en-US")} ms` : "within normal limits";
    const resolvedNote =
      incident && incident.status === "RESOLVED"
        ? ` The most recent incident lasted ${formatDuration(incident.durationSeconds)} and has recovered.`
        : "";
    return {
      summary: `Your website is currently reachable and responding normally (${latencyStr}).${resolvedNote}`,
      likelyCause:
        incident && incident.status === "RESOLVED"
          ? `The previous outage (${incident.errorCode ?? "check failure"}) is no longer occurring on the latest check.`
          : "All recent HTTP and TLS checks succeeded below the slow response threshold.",
      evidence: [
        `Latest check status is UP${statusCode !== null ? ` with HTTP ${statusCode}` : ""}.`,
        responseTimeMs !== null
          ? `Response time (${responseTimeMs} ms) is below the ${slowThresholdMs} ms threshold.`
          : "No timeout or connection error recorded.",
      ],
      recommendedActions:
        incident && incident.status === "RESOLVED"
          ? [
              "Review server and application logs around the incident start time to identify the root trigger.",
              "Verify whether the recovery was automatic or followed a recent deployment or restart.",
            ]
          : ["No immediate action required; continue routine monitoring."],
      confidence: "high",
    };
  }

  // 2. SLOW website
  if (status === "SLOW") {
    const seconds = responseTimeMs !== null ? (responseTimeMs / 1000).toFixed(2) : "several";
    const msText = responseTimeMs !== null ? `${responseTimeMs.toLocaleString("en-US")} ms` : "above threshold";
    return {
      summary: `Your website is responding, but it is taking longer than expected. The latest response took ${seconds} seconds (${msText}), exceeding the configured ${slowThresholdMs.toLocaleString("en-US")} ms threshold.`,
      likelyCause:
        "Possible causes include elevated server CPU/memory load, slow database queries, uncached upstream API calls, or network congestion between the monitor and origin.",
      evidence: [
        `HTTP ${statusCode ?? "200-399"} returned successfully, confirming the server is reachable.`,
        `Measured response time of ${msText} exceeds the ${slowThresholdMs.toLocaleString("en-US")} ms slow threshold.`,
      ],
      recommendedActions: [
        "Inspect server CPU, memory, and worker queue saturation during this window.",
        "Check slow database query logs and external third-party API latency.",
        "Verify CDN or reverse-proxy cache hit rates for the monitored endpoint.",
      ],
      confidence: "medium",
    };
  }

  // 3. DOWN: classify by errorCode and HTTP status code
  if (errorCode === "DNS_FAILURE") {
    return {
      summary: "The monitoring worker could not resolve the website's domain name to an IP address.",
      likelyCause:
        "Possible causes include expired or misconfigured DNS records, authoritative nameserver outages, or a domain registration lapse.",
      evidence: [
        errorMessage ? `DNS resolver reported: ${errorMessage}.` : "DNS lookup failed before a TCP connection could be opened.",
        incident ? `Outage has persisted for ${formatDuration(incident.durationSeconds)}.` : "Check failed at the DNS stage.",
      ],
      recommendedActions: [
        "Verify A, AAAA, and CNAME records for the hostname using a public DNS lookup tool.",
        "Check domain registrar status and authoritative DNS provider health.",
        "Confirm no recent DNS changes introduced an invalid target or missing record.",
      ],
      confidence: "high",
    };
  }

  if (errorCode === "TLS_ERROR") {
    // Name the exact certificate problem when Node reported one.
    const msg = errorMessage ?? "";
    const specific = msg.includes("CERT_HAS_EXPIRED")
      ? {
          summary:
            "SSL certificate expired. The website's security certificate is out of date, so browsers show a security warning and visitors cannot open the site safely.",
          likelyCause:
            "The SSL/TLS certificate passed its expiry date and was not renewed (for example, automatic Let's Encrypt renewal failed or was never set up).",
        }
      : msg.includes("ALTNAME") || msg.includes("HOSTNAME_MISMATCH")
        ? {
            summary:
              "The SSL certificate belongs to a different domain name, so browsers do not trust this site.",
            likelyCause:
              "The certificate served does not list this hostname in its subject alternative names (wrong certificate deployed, or a missing www/subdomain entry).",
          }
        : msg.includes("SELF_SIGNED")
          ? {
              summary:
                "The website uses a self-signed SSL certificate, which browsers do not trust.",
              likelyCause:
                "The certificate was not issued by a trusted certificate authority (common on test servers or misconfigured proxies).",
            }
          : null;
    return {
      summary:
        specific?.summary ??
        "The monitoring system could not establish a trusted HTTPS connection to the website.",
      likelyCause:
        specific?.likelyCause ??
        "The TLS/SSL certificate may be expired, self-signed, mismatched for the hostname, or missing an intermediate certificate in the chain.",
      evidence: [
        errorMessage ? `TLS handshake error: ${errorMessage}.` : "TLS/SSL verification failed during the HTTPS handshake.",
        "Certificate validation is strictly enforced by the monitor.",
      ],
      recommendedActions: [
        "Inspect the live certificate expiration date, subject alternative names (SANs), and full chain.",
        "Check automated certificate renewal (such as ACME / Let's Encrypt) logs on the load balancer or origin.",
        "Ensure the reverse proxy serves all required intermediate certificates.",
      ],
      confidence: "high",
    };
  }

  if (errorCode === "CONNECTION_TIMEOUT" || errorCode === "TIMEOUT") {
    const isConnect = errorCode === "CONNECTION_TIMEOUT";
    return {
      summary: isConnect
        ? "The monitoring worker could not complete a TCP connection before the connection timeout elapsed."
        : "The server accepted the connection, but did not return HTTP response headers before the request timeout elapsed.",
      likelyCause: isConnect
        ? "Possible causes include a powered-off or overloaded host, a firewall or security group dropping traffic, or severe network packet loss."
        : "Possible causes include hung application workers, exhausted connection pools, deadlocked backend requests, or upstream proxy stalls.",
      evidence: [
        errorMessage ? `Timeout detail: ${errorMessage}.` : `Check aborted with ${errorCode}.`,
        "No valid HTTP response headers were received within the configured timeout.",
      ],
      recommendedActions: isConnect
        ? [
            "Confirm the server or load balancer is running and listening on the expected port (80/443).",
            "Check firewall rules, security groups, or WAF rate-limiting for dropped monitor connections.",
            "Verify host health metrics in your cloud or hosting provider console.",
          ]
        : [
            "Inspect application thread/worker pools and request timeout logs.",
            "Check database locks, slow downstream dependencies, or stalled reverse-proxy upstreams.",
            "Verify whether the endpoint performs heavy uncached work on every request.",
          ],
      confidence: "medium",
    };
  }

  if (errorCode === "CONNECTION_REFUSED") {
    return {
      summary: "The target host actively refused the monitoring connection.",
      likelyCause:
        "The web server or reverse proxy process is likely stopped, crashed, restarting, or not listening on the configured port.",
      evidence: [
        errorMessage ? `Socket response: ${errorMessage}.` : "TCP connection received ECONNREFUSED.",
        "DNS resolved and the host is reachable, meaning the port has no listening service.",
      ],
      recommendedActions: [
        "Check whether Nginx, Caddy, Node.js, or your application service has crashed or is in a restart loop.",
        "Verify the service is bound to the public interface and expected port (80 or 443).",
        "Review recent deployment or container orchestration events.",
      ],
      confidence: "high",
    };
  }

  if (errorCode === "CONNECTION_RESET") {
    return {
      summary: "The remote server or an intermediary abruptly closed the connection before responding.",
      likelyCause:
        "Possible causes include an overloaded server dropping sockets, an upstream proxy mismatch, TLS protocol incompatibility, or an inline firewall/WAF terminating the request.",
      evidence: [
        errorMessage ? `Connection error: ${errorMessage}.` : `Check failed with ${errorCode}.`,
      ],
      recommendedActions: [
        "Check reverse proxy and application crash/OOM logs at the time of the reset.",
        "Verify WAF or DDoS protection rules are not resetting automated HEAD/GET monitor probes.",
      ],
      confidence: "medium",
    };
  }

  if (errorCode === "HOST_UNREACHABLE") {
    return {
      summary: "The network route to the website's server is currently unreachable.",
      likelyCause:
        "Possible causes include routing outages at the hosting provider, an inactive server IP, or BGP/network misconfiguration.",
      evidence: [errorMessage ?? "Network layer reported host or network unreachable."],
      recommendedActions: [
        "Check your hosting provider status dashboard for regional network incidents.",
        "Verify the server's public IP assignment and routing configuration.",
      ],
      confidence: "medium",
    };
  }

  if (errorCode === "HTTP_ERROR" && statusCode !== null) {
    if (statusCode >= 500) {
      const hints: Record<number, string> = {
        500: "an unhandled exception or internal application failure",
        502: "the reverse proxy or CDN receiving an invalid or empty response from the upstream application",
        503: "the server being temporarily overloaded, in maintenance mode, or out of healthy backend instances",
        504: "the gateway or proxy timing out while waiting for the upstream application server",
      };
      const specific = hints[statusCode] ?? "an internal server-side failure";
      return {
        summary: `The website returned an HTTP ${statusCode} server error.`,
        likelyCause: `An HTTP ${statusCode} response usually indicates ${specific}.`,
        evidence: [
          `Origin responded with HTTP status code ${statusCode}.`,
          errorMessage ? `Recorded message: ${errorMessage}.` : "HTTP 5xx status codes are classified as DOWN.",
        ],
        recommendedActions: [
          "Inspect application and reverse-proxy error logs corresponding to the check timestamp.",
          "Check backend service health, memory usage, and database connectivity.",
          statusCode === 502 || statusCode === 504
            ? "Verify that upstream application processes are running and responding within proxy timeouts."
            : "Review recent code deployments or configuration changes.",
        ],
        confidence: "high",
      };
    }

    if (statusCode >= 400 && statusCode < 500) {
      const hints: Record<number, string> = {
        401: "the endpoint requires authentication credentials",
        403: "a WAF, CDN, or server access rule is blocking automated monitor requests",
        404: "the monitored URL path does not exist or was moved",
        429: "rate limiting is throttling monitoring requests",
      };
      const specific = hints[statusCode] ?? "the server rejected the client request";
      return {
        summary: `The website returned an HTTP ${statusCode} client error.`,
        likelyCause: `An HTTP ${statusCode} response indicates ${specific}.`,
        evidence: [
          `Origin responded with HTTP status code ${statusCode}.`,
          "HTTP 4xx status codes are classified as DOWN by monitoring policy.",
        ],
        recommendedActions: [
          statusCode === 404
            ? "Confirm the monitored URL path is correct and has not been renamed or removed."
            : statusCode === 403 || statusCode === 429
              ? "Check WAF, Cloudflare, or rate-limiting rules to allow the PulseUptimeMonitor user-agent."
              : "Verify that the monitored URL points to a publicly accessible health or status endpoint.",
        ],
        confidence: "high",
      };
    }
  }

  if (errorCode === "TOO_MANY_REDIRECTS" || errorCode === "INVALID_REDIRECT") {
    return {
      summary:
        errorCode === "TOO_MANY_REDIRECTS"
          ? "The website entered a redirect loop or exceeded the maximum allowed redirects (5)."
          : "The website returned a malformed or disallowed redirect target.",
      likelyCause:
        "Possible causes include conflicting HTTP-to-HTTPS or www-to-apex redirect rules, or a redirect pointing to a restricted address.",
      evidence: [errorMessage ?? `Redirect handling failed with ${errorCode}.`],
      recommendedActions: [
        "Inspect HTTP Location headers returned by the URL to trace the redirect chain.",
        "Check CDN, load balancer, and application redirect rules for circular hops.",
      ],
      confidence: "high",
    };
  }

  if (errorCode === "BLOCKED_DESTINATION") {
    return {
      summary: "The monitoring check was blocked by SSRF security controls.",
      likelyCause:
        "The domain resolved to a private, loopback, link-local, or reserved IP address, or redirected to an internal destination.",
      evidence: [errorMessage ?? "Destination failed public-IP validation."],
      recommendedActions: [
        "Verify the domain's public DNS records do not point to internal or RFC 1918 addresses.",
        "Confirm the URL does not redirect to localhost or cloud metadata endpoints.",
      ],
      confidence: "high",
    };
  }

  return {
    summary: "The website failed its latest availability check.",
    likelyCause:
      errorMessage
        ? `The probe encountered an unexpected error (${errorMessage}).`
        : "An unexpected network or protocol failure prevented a valid HTTP 200-399 response.",
    evidence: [
      errorCode ? `Error code: ${errorCode}` : "Check status is DOWN.",
      errorMessage ? `Detail: ${errorMessage}` : "No HTTP 200-399 response was received.",
    ],
    recommendedActions: [
      "Inspect the recent check history and server logs around the failure timestamp.",
      "Test reachability from an external network to verify whether the issue is persistent.",
    ],
    confidence: "low",
  };
}

