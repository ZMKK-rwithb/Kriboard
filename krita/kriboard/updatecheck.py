# -*- coding: utf-8 -*-
"""新版本检查：读取 GitHub 仓库最新一次 Release，取出发布性质与精简公告。

约定（发布时写进 Release 正文开头）：
    更新性质：常规更新 / 修复更新 / 增强版
    精简公告：一句话说清这版改了什么

正文里没有这两行时按版本号推断：
    - 末尾是 -数字（0.0.2-1、0.0.2-beta-enhance-1219，日期后缀也算）→ 修复更新
    - 带 enhance 后缀（不带 -数字 尾巴）                          → 增强版
    - 其余（0.0.2 → 0.0.3）                                      → 常规更新
公告则退回正文第一段。

只用标准库。国内网络默认走 gh-proxy 加速入口，直连 GitHub 作备选；
都不通时返回 None，界面上只是不提醒，不影响面板使用。
"""

import html
import json
import os
import re
import time
import urllib.request
import xml.etree.ElementTree as ET

REPO = "ZMKK-rwithb/Kriboard"
PROXY = "https://gh-proxy.com/"
# 提醒卡的「发布页」指向官网更新公告：GitHub Release 页在国内网络多半打不开
SITE = "https://zmkk-rwithb.github.io/Kriboard/#updates"
API_LIST = "https://api.github.com/repos/%s/releases?per_page=10" % REPO
ATOM = "https://github.com/%s/releases.atom" % REPO

KIND_LABEL = {"regular": "常规更新", "fix": "修复更新", "enhance": "增强版"}
_KIND_WORDS = {
    "enhance": ("增强", "enhance"),
    "fix": ("修复", "fix", "补丁", "patch"),
    "regular": ("常规", "regular"),
}

# 「更新性质：增强版」「- **精简公告**：……」这类行（允许引用块、列表符号、加粗）
_KIND_LINE = re.compile(
    r"^\s*(?:>\s*)?(?:[-*]\s*)?(?:\*\*)?(?:更新)?(?:性质|类型)(?:\*\*)?\s*[:：]\s*(.+?)\s*$", re.M)
_SUM_LINE = re.compile(
    r"^\s*(?:>\s*)?(?:[-*]\s*)?(?:\*\*)?(?:精简)?公告(?:\*\*)?\s*[:：]\s*(.+?)\s*$", re.M)


def normalize(v):
    """去掉标签前缀 v，留纯版本号。"""
    s = (v or "").strip()
    if s[:1] in ("v", "V"):
        s = s[1:]
    return s


def classify(version):
    """按版本号判断发布性质：常规更新 / 修复更新 / 增强版。

    末尾带 -数字 的都算修复更新（含日期后缀 0.0.2-beta-enhance-1219），比 enhance 先判；
    不带尾巴的 enhance 才是增强版。
    """
    v = normalize(version).lower()
    if re.search(r"-\d+$", v):
        return "fix"
    if "enhance" in v:
        return "enhance"
    return "regular"


def version_key(v):
    """把版本号变成可比较的键；不是数字开头就返回 None。

    同一核心版本（0.0.2）下的先后：
        beta < 正式 < enhance < -数字（修复；带日期尾巴的 enhance 修复也排在这一档）
    例：0.0.2-beta < 0.0.2-beta2 < 0.0.2 < 0.0.2-1 < 0.0.2-beta-enhance-1219；
        0.0.2-beta-enhance < 0.0.2-beta-enhance-1219；
        0.1.1-fresh < 0.1.1-fresh-1231 < 0.1.1-fresh-1232。
    """
    s = normalize(v).lower()
    m = re.match(r"^(\d+)(?:\.(\d+))?(?:\.(\d+))?(.*)$", s)
    if not m:
        return None
    core = (int(m.group(1)), int(m.group(2) or 0), int(m.group(3) or 0))
    rest = (m.group(4) or "").strip(" ._-")
    if not rest:
        return (core, 1, 0)
    if "enhance" in rest:
        tail = re.search(r"-(\d+)$", rest)
        if tail:
            return (core, 3, int(tail.group(1)))
        return (core, 2, 0)
    if re.match(r"^\d+$", rest):
        return (core, 3, int(rest))
    if rest.startswith("beta"):
        tail = re.search(r"(\d+)$", rest)
        return (core, 0, int(tail.group(1)) if tail else 0)
    # 带日期尾巴的后缀（如 0.1.1-fresh-1231）：排在不带日期尾巴的同后缀（0.1.1-fresh）之后
    tail = re.search(r"-(\d+)$", rest)
    if tail:
        return (core, 4, int(tail.group(1)))
    return (core, 4, 0)


def is_newer(latest, current):
    """latest 是否比 current 新。无法比较时，只要两者不同就算新。"""
    lat, cur = normalize(latest), normalize(current)
    if not lat:
        return False
    if not cur:
        return True
    if lat.lower() == cur.lower():
        return False
    a, b = version_key(lat), version_key(cur)
    if a is None or b is None:
        return True
    return a > b


def _clean_inline(s):
    s = (s or "").strip()
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = s.replace("**", "").replace("__", "").replace("`", "")
    s = re.sub(r"\s+", " ", s).strip()
    return s.strip("\"'「」")


def _kind_from_word(word):
    w = (word or "").lower()
    for kind in ("enhance", "fix", "regular"):
        for key in _KIND_WORDS[kind]:
            if key in w:
                return kind
    return ""


def body_meta(body):
    """从 Release 正文里取 更新性质 / 精简公告。"""
    out = {"kind": "", "summary": ""}
    text = body or ""
    m = _KIND_LINE.search(text)
    if m:
        out["kind"] = _kind_from_word(m.group(1))
    m = _SUM_LINE.search(text)
    if m:
        s = _clean_inline(m.group(1))
        if len(s) > 220:
            s = s[:220].rstrip("，。、;,. ") + "…"
        out["summary"] = s
    return out


def _md_to_lines(body):
    text = (body or "").replace("\r\n", "\n").replace("\r", "\n")
    out = []
    for ln in text.split("\n"):
        s = ln.strip()
        if not s or s.startswith("```") or s.startswith("<!--"):
            continue
        s = re.sub(r"^#{1,6}\s*", "", s)
        s = re.sub(r"^>\s?", "", s)
        s = re.sub(r"^[-*+]\s+", "", s)
        s = re.sub(r"^\d+[.)]\s+", "", s)
        if re.match(r"^[|:\-\s]+$", s):
            continue
        s = _clean_inline(s.replace("|", " "))
        if s:
            out.append(s)
    return out


def _html_to_text(s):
    s = s or ""
    s = re.sub(r"(?i)<br\s*/?>", "\n", s)
    s = re.sub(r"(?i)<li[^>]*>", "\n- ", s)
    s = re.sub(r"(?i)</(p|div|h[1-6]|li|tr|ul|ol)>", "\n", s)
    s = re.sub(r"<[^>]+>", "", s)
    return html.unescape(s)


def _fallback_summary(body, limit=96):
    """正文里没写「精简公告」时，退而取第一段说明文字。"""
    skip = re.compile(r"^(?:更新)?(?:性质|类型|精简公告|公告)\s*[:：]")
    for ln in _md_to_lines(body):
        if skip.match(ln):
            continue
        # 开头那种「Kriboard 0.0.3 · 前端构建号…」抬头不算公告
        if re.match(r"^(Kriboard|kriboard)\s+v?\d", ln):
            continue
        if len(ln) > limit:
            return ln[:limit].rstrip("，。、;,. ") + "…"
        return ln
    return ""


def _norm_release(rel):
    tag = (rel.get("tag_name") or "").strip()
    ver = normalize(tag)
    body = rel.get("body") or ""
    meta = body_meta(body)
    kind = meta.get("kind") or classify(ver)
    summary = meta.get("summary") or _fallback_summary(body)
    assets = []
    for a in (rel.get("assets") or []):
        if not isinstance(a, dict):
            continue
        nm = a.get("name") or ""
        if nm:
            try:
                size = int(a.get("size") or 0)
            except (TypeError, ValueError):
                size = 0
            assets.append({"name": nm, "size": size})
    url = SITE
    return {
        "latest": ver,
        "tag": tag,
        "name": (rel.get("name") or "").strip() or ("Kriboard " + ver),
        "kind": kind,
        "kindLabel": KIND_LABEL.get(kind, KIND_LABEL["regular"]),
        "summary": summary,
        "url": url,
        "published": rel.get("published_at") or rel.get("created_at") or "",
        "assets": assets,
    }


def _parse_json(text):
    obj = json.loads(text)
    if isinstance(obj, dict) and obj.get("tag_name"):
        if obj.get("draft"):
            return None
        return _norm_release(obj)
    if isinstance(obj, list):
        rels = [r for r in obj if isinstance(r, dict) and r.get("tag_name") and not r.get("draft")]
        if not rels:
            return None
        # 刚发布的排最前：published_at 为空（如预发布）时退回 created_at
        rels.sort(key=lambda r: (r.get("published_at") or r.get("created_at") or ""), reverse=True)
        return _norm_release(rels[0])
    return None


def _parse_atom(text):
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        return None
    ns = "{http://www.w3.org/2005/Atom}"
    for e in root.findall(ns + "entry"):
        link = ""
        for l in e.findall(ns + "link"):
            if l.get("rel") == "alternate" and l.get("href"):
                link = l.get("href")
                break
        tag = link.rsplit("/", 1)[-1] if link else ""
        if not tag:
            continue
        rec = {
            "tag_name": tag,
            "name": (e.findtext(ns + "title") or "").strip(),
            "body": _html_to_text(e.findtext(ns + "content") or ""),
            "html_url": link,
            "published_at": e.findtext(ns + "updated") or "",
            "assets": [],
        }
        return _norm_release(rec)
    return None


def sources():
    """按顺序尝试的来源。KRIBOARD_UPDATE_FEED 可覆盖（测试 / 自建镜像用，空格分隔多个 URL）。"""
    custom = (os.environ.get("KRIBOARD_UPDATE_FEED") or "").strip()
    if custom:
        return custom.split()
    # gh-proxy 在前：国内网络直连 api.github.com 往往不通，先说国内能走的那条
    return [PROXY + API_LIST, API_LIST, PROXY + ATOM, ATOM]


def _http_get(url, timeout):
    req = urllib.request.Request(url, headers={
        "User-Agent": "kriboard-update-check",
        "Accept": "application/json, application/atom+xml, */*;q=0.8",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read(1024 * 1024)
    return raw.decode("utf-8", "replace")


def fetch_latest(timeout=5.0):
    """依次尝试各来源，返回 (normalized_release, source_url)；全失败返回 (None, None)。"""
    for url in sources():
        try:
            text = _http_get(url, timeout)
        except Exception:  # noqa: BLE001
            continue
        try:
            if text.lstrip()[:1] in ("{", "["):
                info = _parse_json(text)
            else:
                info = _parse_atom(text)
        except Exception:  # noqa: BLE001
            info = None
        if info and info.get("latest"):
            return info, url
    return None, None


def check(current, timeout=5.0):
    """对照当前插件版本，返回给界面用的更新信息（ok=False 表示这次没查到）。"""
    info, src = fetch_latest(timeout)
    stamp = int(time.time())
    if info is None:
        return {"ok": False, "current": normalize(current), "checked": stamp}
    out = dict(info)
    out["ok"] = True
    out["current"] = normalize(current)
    out["hasUpdate"] = bool(is_newer(info["latest"], current))
    out["source"] = src
    out["checked"] = stamp
    return apply_ignore(out)


def prefs_path():
    """「忽略本次更新」存在插件端 ~/.kriboard/update_prefs.json，重开面板/换浏览器都记得住。
    测试可用 KRIBOARD_UPDATE_PREFS 指到临时文件，绝不碰真实用户目录。"""
    custom = (os.environ.get("KRIBOARD_UPDATE_PREFS") or "").strip()
    if custom:
        return custom
    return os.path.join(os.path.expanduser("~"), ".kriboard", "update_prefs.json")


def load_ignored():
    """读当前被忽略的版本号（纯版本号，不带 v 前缀）；没设过或文件坏了返回空串。"""
    p = prefs_path()
    try:
        with open(p, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, dict):
            return normalize(str(data.get("ignored") or ""))
    except (OSError, ValueError, TypeError):
        pass
    return ""


def save_ignored(tag):
    """写入被忽略的版本（空串表示取消忽略）。原子替换，失败返回 False 不抛异常。"""
    t = normalize(str(tag or ""))
    p = prefs_path()
    data = {}
    try:
        with open(p, "r", encoding="utf-8") as fh:
            old = json.load(fh)
        if isinstance(old, dict):
            data = old
    except (OSError, ValueError, TypeError):
        data = {}
    data["ignored"] = t
    folder = os.path.dirname(os.path.abspath(p))
    try:
        if folder:
            os.makedirs(folder, exist_ok=True)
        tmp = p + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(data, fh, ensure_ascii=False)
        os.replace(tmp, p)
        return True
    except OSError:
        return False


def apply_ignore(info, ignored=None):
    """给更新结果附上忽略状态，不改 hasUpdate 的原始事实：
      hasUpdate —— 最新 Release 是否确实比当前插件新
      ignored   —— 用户选择忽略的那个版本号（空串 = 没忽略任何版本）
      muted     —— 本次是否应当保持安静（有新版，但新版正是被忽略的那一个）。
    用户忽略 v1 后 muted=True；等 v2 发布时 latest 变成 v2 ≠ v1，muted 自动回到 False，
    于是「直到更新的版本发布才再次提醒、新版本同样可忽略」自然成立。
    """
    out = dict(info or {})
    ig = load_ignored() if ignored is None else normalize(ignored)
    out["ignored"] = ig
    latest = normalize(str(out.get("latest") or ""))
    out["muted"] = bool(out.get("hasUpdate") and ig and latest and latest.lower() == ig.lower())
    return out
