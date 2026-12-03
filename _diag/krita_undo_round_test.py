from krita import Krita
from PyQt5.QtCore import QCoreApplication, QTimer
import time

app = Krita.instance()


def out(*a):
    print(" ".join(str(x) for x in a))


def names(d):
    return [n.name() for n in d.rootNode().childNodes()]


def uids(pr):
    return [n.uniqueId() for n in pr.childNodes()]


def find(root, name):
    for n in root.childNodes():
        if n.name() == name:
            return n
    return None


win = app.activeWindow()
d = app.createDocument(64, 64, "kbround", "RGBA", "U8", "", 72.0)
win.addView(d)
app.setActiveDocument(d)
out("[0] active:", app.activeDocument().name())

root = d.rootNode()
for i in range(5):
    root.addChildNode(d.createNode("L%d" % i, "paintlayer"), None)
d.refreshProjection()
base = names(d)
out("[0] base:", base)

st = {"undo": None, "ug": False, "redo": None, "rg": False}


def undo_follow(tries=0):
    if st["ug"]:
        return
    snap = st["undo"]
    if not snap:
        out("    [undo_follow] 没有快照，放弃")
        return
    nd, pr = snap["node"], snap["parent"]
    full = snap.get("after") or []
    uid = nd.uniqueId()
    want = [x for x in full if x != uid]
    try:
        cur = uids(pr)
    except Exception:
        st["undo"] = None
        return
    out("    [undo_follow] tries=%d cur==after:%s cur==after去node:%s" % (tries, cur == full, cur == want))
    if cur == full:
        if tries < 3:
            QTimer.singleShot(0, lambda: undo_follow(tries + 1))
        else:
            st["undo"] = None
        return
    if cur != want:
        out("    [undo_follow] 序列不符，放弃")
        st["undo"] = None
        return
    st["undo"] = None
    old = snap.get("old")
    if old is not None:
        st["redo"] = {"node": nd, "parent": old, "new": pr,
                      "before": snap.get("before") or [],
                      "after": full, "at": time.time()}
        out("    [undo_follow] 记下重做快照")
    st["ug"] = True
    try:
        app.action("edit_undo").trigger()
    finally:
        st["ug"] = False
    out("    [undo_follow] 补了第二刀")


def on_undo():
    if st["ug"] or not st["undo"]:
        return
    out("    [hook-undo] 排到下一拍")
    QTimer.singleShot(0, undo_follow)


def redo_follow(tries=0):
    if st["rg"]:
        return
    snap = st["redo"]
    if not snap:
        out("    [redo_follow] 没有快照，放弃")
        return
    nd, old = snap["node"], snap["parent"]
    baseu = snap.get("before") or []
    uid = nd.uniqueId()
    want = [x for x in baseu if x != uid]
    try:
        cur = uids(old)
    except Exception:
        st["redo"] = None
        return
    out("    [redo_follow] tries=%d cur==before:%s cur==before去node:%s" % (tries, cur == baseu, cur == want))
    if cur == baseu:
        if tries < 3:
            QTimer.singleShot(0, lambda: redo_follow(tries + 1))
        else:
            st["redo"] = None
        return
    if cur != want:
        out("    [redo_follow] 序列不符，放弃")
        st["redo"] = None
        return
    st["redo"] = None
    newp = snap.get("new")
    if newp is not None:
        st["undo"] = {"node": nd, "parent": newp, "old": old,
                      "before": baseu,
                      "after": snap.get("after") or [], "at": time.time()}
        out("    [redo_follow] 记下撤销快照")
    st["rg"] = True
    try:
        app.action("edit_redo").trigger()
    finally:
        st["rg"] = False
    out("    [redo_follow] 补了第二刀")


def on_redo():
    if st["rg"] or not st["redo"]:
        return
    out("    [hook-redo] 排到下一拍")
    QTimer.singleShot(0, redo_follow)


app.action("edit_undo").triggered.connect(on_undo)
app.action("edit_redo").triggered.connect(on_redo)
out("[0] hook 已挂 undo+redo")


def press(aid):
    app.action(aid).trigger()
    for _ in range(12):
        QCoreApplication.processEvents()
    d.waitForDone()


def do_move(node_name, above_name):
    node = find(root, node_name)
    above = find(root, above_name)
    oldp = node.parentNode()
    before = uids(oldp)
    node.parentNode().removeChildNode(node)
    root.addChildNode(node, above)
    d.refreshProjection()
    st["undo"] = {"node": node, "parent": root, "old": oldp,
                  "before": before, "after": uids(root), "at": time.time()}
    st["redo"] = None
    return names(d)


m1 = do_move("L4", "L0")
out("[1] moved1:", m1)

out("[1] 撤销 ...")
press("edit_undo")
out("[1] after :", names(d))
out("[1] 回位:", names(d) == base)

out("[1] 重做 ...")
press("edit_redo")
out("[1] after :", names(d))
out("[1] 重做对:", names(d) == m1)

m2 = do_move("L4", "L2")
out("[2] moved2:", m2)
out("[2] 移动生效:", m2 != m1)

out("[2] 撤销 ...")
press("edit_undo")
out("[2] after :", names(d))
out("[2] 回位到 moved1:", names(d) == m1)

out("[2] 重做 ...")
press("edit_redo")
out("[2] after :", names(d))
out("[2] 重做对:", names(d) == m2)

out("[3] 再来一轮 撤销 ...")
press("edit_undo")
out("[3] after :", names(d))
out("[3] 回位到 moved1:", names(d) == m1)

out("[3] 再来一轮 重做 ...")
press("edit_redo")
out("[3] after :", names(d))
out("[3] 重做对:", names(d) == m2)

out("[4] 第三轮 撤销 ...")
press("edit_undo")
out("[4] after :", names(d))
out("[4] 回位到 moved1:", names(d) == m1)

out("[5] 干扰测试：移动后画一笔（新增图层冒充），再撤销 ...")
m3 = do_move("L4", "L3")
out("[5] moved3:", m3)
extra = d.createNode("TEMP", "paintlayer")
root.addChildNode(extra, None)
d.refreshProjection()
out("[5] 加了临时图层:", names(d))
press("edit_undo")
out("[5] 撤销一次后:", names(d))
out("[5] 只撤掉了临时图层（没误补刀）:", "TEMP" not in names(d) and "L4" in names(d))

d.setModified(False)
d.close()
out("=== 完 ===")
