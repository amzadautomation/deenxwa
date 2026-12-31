"""
Custom APIs for the AI "API Request" tool.

A business registers its own HTTPS endpoints (order status, stock,
booking slots, its CRM...). Each one becomes a function the AI can call:
the AI fills the parameters from the chat, we make the request, and the
AI answers the customer from the response.

Stored on AiSettings.custom_apis as a list of dicts:
  id, name, tool_name, description, method (GET|POST), url,
  params: [{name, description, required}], send_customer (bool),
  headers_encrypted (encrypted JSON {name: value}), enabled

Safety: HTTPS only; the host must resolve to public IP addresses only
(no localhost / private / Docker-internal / cloud-metadata ranges) and
the request is pinned to the checked IP, so a DNS change between check
and call cannot redirect it inside our network. No redirects followed,
10 s timeout, response capped at 64 KB.
"""
import asyncio
import ipaddress
import json
import re
import socket
import time
import uuid
from typing import Any
from urllib.parse import quote, urlencode, urlsplit, urlunsplit

import httpx

from app.core.encryption import decrypt_value, encrypt_value
from app.core.logging import get_logger

logger = get_logger(__name__)

MAX_APIS = 10
MAX_PARAMS = 8
TIMEOUT_S = 10
MAX_BYTES = 64 * 1024
MODEL_CHARS = 3000
PARAM_RE = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]{0,39}$")
PLACEHOLDER_RE = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")
BUILTIN_VARS = {"customer_phone", "customer_name"}
BLOCKED_HEADERS = {"host", "content-length", "transfer-encoding", "connection"}


class CustomApiError(Exception):
    pass


# ─── Definition helpers ─────────────────────────────────────────────

def tool_name_for(name: str, taken: set[str]) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:40] or "call"
    base = f"api_{slug}"
    out, i = base, 2
    while out in taken:
        out = f"{base}_{i}"
        i += 1
    return out


def validate_definition(d: dict) -> None:
    """Raises CustomApiError with a message fit for the settings screen."""
    if not str(d.get("name") or "").strip():
        raise CustomApiError("Give the API a name.")
    if len(str(d.get("description") or "").strip()) < 10:
        raise CustomApiError("Describe when the AI should use this API (at least a sentence).")
    if d.get("method") not in ("GET", "POST"):
        raise CustomApiError("Method must be GET or POST.")
    url = str(d.get("url") or "").strip()
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        raise CustomApiError("The URL must start with https://")
    if PLACEHOLDER_RE.search(parts.netloc):
        raise CustomApiError("Placeholders like {{order_id}} can be used in the path or query, not in the domain.")
    params = d.get("params") or []
    if len(params) > MAX_PARAMS:
        raise CustomApiError(f"At most {MAX_PARAMS} parameters.")
    names = set()
    for p in params:
        n = str(p.get("name") or "")
        if not PARAM_RE.match(n):
            raise CustomApiError(f"Parameter name '{n}' is invalid: use letters, numbers and _ (e.g. order_id).")
        if n in BUILTIN_VARS:
            raise CustomApiError(f"'{n}' is filled automatically; don't add it as a parameter.")
        if n in names:
            raise CustomApiError(f"Parameter '{n}' is listed twice.")
        names.add(n)
    for ph in PLACEHOLDER_RE.findall(url):
        if ph not in names and ph not in BUILTIN_VARS:
            raise CustomApiError(f"The URL uses {{{{{ph}}}}} but there is no parameter named '{ph}'.")


def encrypt_headers(headers: dict[str, str]) -> str | None:
    clean = {}
    for k, v in (headers or {}).items():
        k = str(k).strip()
        if not k:
            continue
        if k.lower() in BLOCKED_HEADERS or not re.match(r"^[A-Za-z0-9-]{1,64}$", k):
            raise CustomApiError(f"Header '{k}' is not allowed.")
        clean[k] = str(v)
    return encrypt_value(json.dumps(clean)) if clean else None


def decrypt_headers(blob: str | None) -> dict[str, str]:
    if not blob:
        return {}
    try:
        return json.loads(decrypt_value(blob))
    except Exception:
        return {}


def public_view(d: dict) -> dict:
    """What the settings screen may see: header names, never values."""
    headers = decrypt_headers(d.get("headers_encrypted"))
    return {
        "id": d["id"], "name": d["name"], "tool_name": d["tool_name"],
        "description": d.get("description", ""), "method": d.get("method", "GET"),
        "url": d.get("url", ""), "params": d.get("params") or [],
        "send_customer": bool(d.get("send_customer")), "enabled": bool(d.get("enabled", True)),
        "headers": [{"name": k, "value_masked": (v[:3] + "•••" if len(v) > 6 else "•••")} for k, v in headers.items()],
    }


def build_schema(d: dict) -> dict:
    props, required = {}, []
    for p in d.get("params") or []:
        props[p["name"]] = {"type": "string", "description": str(p.get("description") or p["name"])[:200]}
        if p.get("required"):
            required.append(p["name"])
    params: dict[str, Any] = {"type": "object", "properties": props}
    if required:
        params["required"] = required
    return {"type": "function", "function": {
        "name": d["tool_name"],
        "description": (f"{d['description'].strip()[:600]} (Calls the business's own '{d['name']}' API "
                        "and returns its response. Ask the customer for any required value you don't have.)"),
        "parameters": params,
    }}


# ─── Calling ──────────────────────────────────────────────────────

async def _public_ip(host: str, port: int) -> str:
    try:
        ip = ipaddress.ip_address(host)
        candidates = [str(ip)]
    except ValueError:
        loop = asyncio.get_running_loop()
        try:
            infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror:
            raise CustomApiError(f"Could not find the server '{host}'.")
        candidates = list(dict.fromkeys(i[4][0] for i in infos))
    if not candidates:
        raise CustomApiError(f"Could not find the server '{host}'.")
    for c in candidates:
        if not ipaddress.ip_address(c.split("%")[0]).is_global:
            raise CustomApiError("This URL points to a private or internal address, which is not allowed.")
    return candidates[0]


def _fill(template: str, values: dict[str, str]) -> str:
    return PLACEHOLDER_RE.sub(lambda m: quote(values.get(m.group(1), ""), safe=""), template)


async def call(d: dict, args: dict, customer: dict | None = None) -> dict:
    """Make the request. Returns {ok, status, ms, body} — body already
    trimmed for display. Raises CustomApiError for setup problems."""
    customer = customer or {}
    declared = {p["name"] for p in d.get("params") or []}
    values = {k: str(v) for k, v in (args or {}).items() if k in declared and v is not None}
    for p in d.get("params") or []:
        if p.get("required") and not values.get(p["name"], "").strip():
            raise CustomApiError(f"Missing required value: {p['name']}")
    builtins = {"customer_phone": customer.get("phone") or "", "customer_name": customer.get("name") or ""}
    fill_vals = {**values, **builtins}

    url = _fill(d["url"].strip(), fill_vals)
    in_url = set(PLACEHOLDER_RE.findall(d["url"]))
    extra = {k: v for k, v in values.items() if k not in in_url}
    if d.get("send_customer"):
        extra.update({k: v for k, v in builtins.items() if v})

    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname:
        raise CustomApiError("The URL must start with https://")
    host = parts.hostname
    port = parts.port or 443
    ip = await _public_ip(host, port)

    query = parts.query
    body = None
    if d.get("method") == "GET" and extra:
        query = (query + "&" if query else "") + urlencode(extra)
    elif d.get("method") == "POST":
        body = extra

    # Pin the connection to the IP we checked; TLS still verifies `host`.
    ip_host = f"[{ip}]" if ":" in ip else ip
    netloc = ip_host + (f":{parts.port}" if parts.port else "")
    pinned = urlunsplit(("https", netloc, parts.path or "/", query, ""))
    headers = {**decrypt_headers(d.get("headers_encrypted")), "Host": host,
               "User-Agent": "DeenX-AI/1.0", "Accept": "application/json, text/plain;q=0.9, */*;q=0.5"}

    t0 = time.monotonic()
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S, follow_redirects=False) as client:
            req = client.build_request(d.get("method", "GET"), pinned, headers=headers,
                                       json=body if body is not None else None,
                                       extensions={"sni_hostname": host})
            resp = await client.send(req, stream=True)
            try:
                chunks, size = [], 0
                async for chunk in resp.aiter_bytes():
                    chunks.append(chunk)
                    size += len(chunk)
                    if size >= MAX_BYTES:
                        break
            finally:
                await resp.aclose()
    except httpx.TimeoutException:
        raise CustomApiError(f"The API did not answer within {TIMEOUT_S} seconds.")
    except httpx.HTTPError as e:
        raise CustomApiError(f"Could not reach the API: {str(e)[:150]}")
    ms = int((time.monotonic() - t0) * 1000)

    raw = b"".join(chunks)[:MAX_BYTES].decode("utf-8", errors="replace")
    text = raw
    try:
        text = json.dumps(json.loads(raw), ensure_ascii=False, separators=(",", ":"))
    except ValueError:
        text = re.sub(r"\s+", " ", raw).strip()
    if 300 <= resp.status_code < 400:
        text = f"(redirect to {resp.headers.get('location', '?')} — redirects are not followed; use the final URL)"
    return {"ok": 200 <= resp.status_code < 300, "status": resp.status_code, "ms": ms, "body": text}


async def run_for_ai(d: dict, args: dict, customer: dict) -> str:
    """Tool result text for the model."""
    try:
        r = await call(d, args, customer)
    except CustomApiError as e:
        logger.info("custom_api_error", api=d.get("tool_name"), error=str(e)[:200])
        if str(e).startswith("Missing required value"):
            return f"{e}. Ask the customer for it, then try again."
        return f"The {d['name']} API could not be used right now ({e}). Tell the customer the team will check and follow up."
    logger.info("custom_api_called", api=d.get("tool_name"), status=r["status"], ms=r["ms"])
    body = r["body"][:MODEL_CHARS] + (" …(cut)" if len(r["body"]) > MODEL_CHARS else "")
    if not r["ok"]:
        return (f"The {d['name']} API answered with an error (HTTP {r['status']}): {body[:500]}. "
                "Do not guess the answer; tell the customer the team will check.")
    return (f"Response from the {d['name']} API (HTTP {r['status']}):\n{body}\n\n"
            "Answer the customer from this data only, in plain words. Never show raw JSON, ids or "
            "internal fields that don't matter to them.")


def new_definition(payload: dict, existing: list[dict]) -> dict:
    taken = {x["tool_name"] for x in existing}
    d = {
        "id": str(uuid.uuid4()),
        "name": payload["name"].strip()[:60],
        "description": payload["description"].strip()[:600],
        "method": payload["method"],
        "url": payload["url"].strip()[:1000],
        "params": [{"name": p["name"], "description": str(p.get("description") or "")[:200],
                    "required": bool(p.get("required"))} for p in payload.get("params") or []],
        "send_customer": bool(payload.get("send_customer")),
        "enabled": bool(payload.get("enabled", True)),
    }
    d["tool_name"] = tool_name_for(d["name"], taken)
    return d
