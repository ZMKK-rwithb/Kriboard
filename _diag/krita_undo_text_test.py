from krita import Krita
from PyQt5.QtCore import QCoreApplication

app = Krita.instance()


def out(*a):
    print(" ".join(str(x) for x in a))


def txt(aid):
    act = app.action(aid)
    if act is None:
        return None
    try:
        return act.text()
    except Exception:
        return "<读取失败>"


win = app.activeWindow()
d = app.createDocument(64, 64, "kbtext", "RGBA", "U8", "", 72.0)
win.addView(d)
app.setActiveDocument(d)
out("[0] active:", app.activeDocument().name())

root = d.rootNode()
out("[1] 刚建文档 undo:", repr(txt("edit_undo")))
out("[1] 刚建文档 redo:", repr(txt("edit_redo")))

n = d.createNode("L0", "paintlayer")
root.addChildNode(n, None)
out("[2] 新增图层 undo:", repr(txt("edit_undo")))

root.removeChildNode(n)
out("[3] 移除图层 undo:", repr(txt("edit_undo")))

root.addChildNode(n, None)
out("[4] 加回图层 undo:", repr(txt("edit_undo")))

m = d.createNode("L1", "paintlayer")
root.addChildNode(m, None)
out("[5] 再加一个 undo:", repr(txt("edit_undo")))

app.action("edit_undo").trigger()
for _ in range(8):
    QCoreApplication.processEvents()
d.waitForDone()
out("[6] 撤销一次后 undo:", repr(txt("edit_undo")))
out("[6] 撤销一次后 redo:", repr(txt("edit_redo")))

app.action("edit_redo").trigger()
for _ in range(8):
    QCoreApplication.processEvents()
d.waitForDone()
out("[7] 重做一次后 undo:", repr(txt("edit_undo")))
out("[7] 重做一次后 redo:", repr(txt("edit_redo")))

d.setModified(False)
d.close()
out("=== 完 ===")
