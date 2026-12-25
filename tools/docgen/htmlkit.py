# -*- coding: utf-8 -*-
"""写章节内容时用的轻量 HTML 小工具，保证标签闭合整齐、表格自动包横向滚动。"""
import html as _html


def esc(s):
    return _html.escape(str(s), quote=True)


def P(s):
    return "<p>%s</p>" % s


def UL(items):
    return "<ul>%s</ul>" % "".join("<li>%s</li>" % x for x in items)


def OL(items):
    return "<ol>%s</ol>" % "".join("<li>%s</li>" % x for x in items)


def H4(s):
    return '<h4 class="sub-h">%s</h4>' % s


def T(headers, rows, widths=None):
    thead = "<thead><tr>%s</tr></thead>" % "".join("<th>%s</th>" % h for h in headers)
    body = []
    for r in rows:
        body.append("<tr>%s</tr>" % "".join("<td>%s</td>" % c for c in r))
    cols = ""
    if widths:
        cols = "<colgroup>%s</colgroup>" % "".join('<col style="width:%s">' % w for w in widths)
    return '<div class="twrap"><table class="dt">%s%s<tbody>%s</tbody></table></div>' % (
        cols, thead, "".join(body)
    )


def CO(kind, title, body_html):
    icons = {"tip": "💡", "why": "🧭", "warn": "⚠️", "danger": "⛔"}
    ic = icons.get(kind, "•")
    return '<div class="co %s"><div class="co-t">%s %s</div>%s</div>' % (
        kind, ic, title, body_html if body_html.startswith("<p") or body_html.startswith("<ul") or body_html.startswith("<ol") else "<p>%s</p>" % body_html
    )


def CODE(code_text):
    return "<pre><code>%s</code></pre>" % esc(code_text.strip("\n"))


def CARDS(pairs):
    out = ['<div class="grid2">']
    for t, b in pairs:
        out.append('<div class="minicard"><div class="mc-t">%s</div><div class="mc-b">%s</div></div>' % (t, b))
    out.append("</div>")
    return "".join(out)


def NEW(text="0.1.0 新"):
    return '<span class="pill new">%s</span>' % esc(text)


def DEVTAG(text="开发者"):
    return '<span class="pill dev">%s</span>' % esc(text)


def SOON(text="未发布"):
    return '<span class="pill soon">%s</span>' % esc(text)


def FIG(src, caption):
    return '<figure class="docfig"><img src="%s" alt="%s" loading="lazy"><figcaption>%s</figcaption></figure>' % (
        esc(src), esc(caption), caption
    )


def K(s):
    return "<kbd>%s</kbd>" % esc(s)
