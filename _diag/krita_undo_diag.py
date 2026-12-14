# Kriboard 图层移动诊断
# 在 Krita 里：工具 -> 脚本 -> Scripter（Python 脚本器），打开本文件，点运行。
# 只会新建临时文档做实验，不碰你正在画的文件。
#
# 要回答的问题：Krita 5.2.13 里哪条路能让「移动一个图层」只占 1 步撤销。

from krita import Krita

app = Krita.instance()


def make_doc(n=5):
    # Krita 5.2 的签名：createDocument(width, height, name, model, depth, profile, resolution)
    doc = app.createDocument(32, 32, "kriboard-diag", "RGBA", "U8", "", 72.0)
    root = doc.rootNode()
    for i in range(n):
        layer = doc.createNode("L%d" % i, "paintlayer")
        root.addChildNode(layer, None)
    return doc, root


def names(root):
    return [n.name() for n in root.childNodes()]


def undo_once(doc):
    # Document 没有 undo()，Krita 的撤销是走 action 的
    app.setActiveDocument(doc)
    act = app.action("edit_undo")
    if act is None:
        raise RuntimeError("找不到 edit_undo action")
    act.trigger()
    doc.waitForDone()


def undo_steps(doc, root, before, limit=8):
    """连按撤销，看第几步才回到初始顺序"""
    for i in range(1, limit + 1):
        undo_once(doc)
        if names(root) == before:
            return i
    return -1


def close_doc(doc):
    # 临时文档别留修改标记，否则关的时候可能弹保存框
    try:
        doc.setModified(False)
    except Exception:
        pass
    try:
        doc.close()
    except Exception:
        pass


print("=" * 60)
print("Krita", app.version())

# ---- 测 1：remove + addChildNode(node, above) ----
doc, root = make_doc()
before = names(root)
kids = root.childNodes()
node = kids[-1]          # 假设 childNodes 从底到顶，取最顶那个
above = kids[1]
try:
    root.removeChildNode(node)
    root.addChildNode(node, above)
    after = names(root)
    steps = undo_steps(doc, root, before)
    print("[1] remove+add(node, above)")
    print("    before:", before)
    print("    after :", after)
    print("    回到初始需要撤销步数:", steps)
except Exception as exc:
    print("[1] 出错:", type(exc).__name__, exc)
close_doc(doc)

# ---- 测 2：setChildNodes 整体重排 ----
doc, root = make_doc()
before = names(root)
kids = root.childNodes()
node = kids[-1]
target = [node] + [n for n in kids if n.name() != node.name()]
try:
    root.setChildNodes(target)
    after = names(root)
    steps = undo_steps(doc, root, before)
    print("[2] setChildNodes")
    print("    before:", before)
    print("    after :", after)
    print("    回到初始需要撤销步数:", steps)
except Exception as exc:
    print("[2] 出错:", type(exc).__name__, exc)
close_doc(doc)

# ---- 测 3：Krita 自带 action move_layer_up ----
doc, root = make_doc()
before = names(root)
try:
    root.childNodes()[0].setName("TARGET")
    doc.setActiveNode(root.childNodes()[0])
    act = app.action("move_layer_up")
    print("[3] action move_layer_up 存在:", act is not None)
    if act is not None:
        act.trigger()
        doc.waitForDone()
        after = names(root)
        steps = undo_steps(doc, root, before)
        print("    before:", before)
        print("    after :", after)
        print("    回到初始需要撤销步数:", steps)
except Exception as exc:
    print("[3] 出错:", type(exc).__name__, exc)
close_doc(doc)

print("=" * 60)
print("把上面整段输出发给我。")
