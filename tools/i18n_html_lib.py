# -*- coding: utf-8 -*-
"""纯标准库 HTML 块/文本切片工具（不重排标签、不改属性，仅按原文精确字符偏移切片）。"""
import re
import html as _html
from html.parser import HTMLParser

BLOCK_TAGS = {"p", "li", "td", "th", "h3", "h4", "h5", "button", "summary"}
SUB_BLOCK_RE = re.compile(r"</?(p|li|ul|ol|table|tr|td|h3|h4|div)\b")


class _Scanner(HTMLParser):
    def __init__(self, text):
        super().__init__(convert_charrefs=False)
        self.text = text
        self.offsets = [0]
        for i, ch in enumerate(text):
            if ch == "\n":
                self.offsets.append(i + 1)
        self.open_stack = []   # [(tag, open_tag_offset, inner_start)]
        self.skip = 0
        self.blocks = []       # [(open_tag_offset, tag, inner_start, inner_end)]

    def pos_off(self):
        line, col = self.getpos()
        return self.offsets[line - 1] + col

    def handle_starttag(self, tag, attrs):
        p = self.pos_off()
        if tag in ("script", "style"):
            self.skip += 1
        tag_end = p + len(self.get_starttag_text() or "")
        if not self.skip and tag in BLOCK_TAGS:
            self.open_stack.append((tag, p, tag_end))

    def handle_startendtag(self, tag, attrs):
        pass

    def handle_endtag(self, tag):
        p = self.pos_off()
        if tag in ("script", "style") and self.skip:
            self.skip -= 1
            return
        if self.skip:
            return
        if tag in BLOCK_TAGS:
            for i in range(len(self.open_stack) - 1, -1, -1):
                if self.open_stack[i][0] == tag:
                    popped = self.open_stack[i:]
                    del self.open_stack[i:]
                    # 按 open_tag_offset 从小到大排回文档顺序
                    popped.sort(key=lambda x: x[1])
                    for tname, o_off, istart in popped:
                        self.blocks.append((o_off, tname, istart, p))
                    break

    def handle_data(self, data):
        pass


def _text_collector(html):
    class TC(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=False)
            self.offsets = [0]
            for i, ch in enumerate(html):
                if ch == "\n":
                    self.offsets.append(i + 1)
            self.skip = 0
            self.cur = None
            self.texts = []

        def pos_off(self):
            line, col = self.getpos()
            return self.offsets[line - 1] + col

        def flush(self):
            if self.cur is not None:
                self.texts.append((self.cur[0], self.cur[1], html[self.cur[0]:self.cur[1]]))
                self.cur = None

        def handle_starttag(self, tag, attrs):
            self.flush()
            if tag in ("script", "style"):
                self.skip += 1

        def handle_startendtag(self, tag, attrs):
            self.flush()

        def handle_endtag(self, tag):
            self.flush()
            if tag in ("script", "style") and self.skip:
                self.skip -= 1

        def handle_comment(self, data):
            self.flush()

        def handle_decl(self, data):
            self.flush()

        def push(self):
            if self.skip:
                return
            p = self.pos_off()
            # 当前文本事件终点：下一个标签 '<' 或文件末尾
            try:
                gt = html.index("<", p)
            except ValueError:
                gt = len(html)
            if self.cur is None:
                self.cur = [p, gt]
            else:
                self.cur[1] = gt

        def handle_data(self, data):
            self.push()

        def handle_entityref(self, name):
            self.push()

        def handle_charref(self, name):
            self.push()

        def close(self):
            super().close()
            self.flush()

    tc = TC()
    tc.feed(html)
    tc.flush()
    return tc.texts


def parse_slices(html):
    sc = _Scanner(html)
    sc.feed(html)
    leaf_blocks = []
    for o_off, tag, istart, iend in sorted(sc.blocks, key=lambda b: b[0]):
        inner = html[istart:iend]
        if SUB_BLOCK_RE.search(inner):
            continue
        leaf_blocks.append((istart, iend, o_off, tag, inner))
    # 按文档顺序（istart）排序，保证与 blocks_*.json 抽取顺序一致
    leaf_blocks.sort(key=lambda b: b[0])

    block_inner_ranges = [(b[0], b[1]) for b in leaf_blocks]
    leftover_texts = []
    for s, e, t in _text_collector(html):
        if not re.search(r"[\u4e00-\u9fff]", t):
            continue
        inside = False
        for bs, be in block_inner_ranges:
            if s >= bs and e <= be:
                inside = True
                break
        if not inside:
            leftover_texts.append((s, e, _html.unescape(t)))
    return leaf_blocks, leftover_texts


def strip_data_kbi(html):
    return re.sub(r'\s+data-kbi="\d+"', "", html)


def add_data_kbi(html):
    html = strip_data_kbi(html)
    leaf_blocks, _ = parse_slices(html)
    # 收集所有开标签插入点（insert offset = o_off + 1 + len(tag)）
    inserts = []
    inners = []
    for idx, (istart, iend, o_off, tag, inner) in enumerate(leaf_blocks):
        inserts.append((o_off + 1 + len(tag), f' data-kbi="{idx}"'))
        inners.append(inner)
    inserts.sort(key=lambda x: x[0])
    out = []
    last = 0
    for pos, ins in inserts:
        out.append(html[last:pos])
        out.append(ins)
        last = pos
    out.append(html[last:])
    return "".join(out), inners


def render_localized_html(html, block_map, text_map, attr_map=None):
    leaf_blocks, leftover_texts = parse_slices(html)
    edits = []
    for istart, iend, o_off, tag, inner in leaf_blocks:
        if inner in block_map:
            edits.append((istart, iend, block_map[inner]))
    for s, e, t in leftover_texts:
        if t in text_map:
            # 文本节点写回原始 HTML 需转义 < > &
            edits.append((s, e, _html.escape(text_map[t], quote=False)))
    edits.sort(key=lambda x: x[0])
    out = []
    last = 0
    for s, e, rep in edits:
        if s < last:
            continue
        out.append(html[last:s])
        out.append(rep)
        last = e
    out.append(html[last:])
    out_s = "".join(out)
    if attr_map:
        def repl_attr(m):
            name, val = m.group(1), m.group(2)
            return f'{name}="{attr_map.get(val, val)}"'
        out_s = re.sub(r'\b(placeholder|aria-label)="([^"]*)"', repl_attr, out_s)
    return out_s
