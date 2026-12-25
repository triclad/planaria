import sys, time
from Xlib import X, display
from Xlib.ext import xtest
d=display.Display(); r=d.screen().root
def wins():
    out=[]
    for w in r.query_tree().children:
        a=w.get_attributes()
        if a.map_state!=X.IsViewable: continue
        g=w.get_geometry(); n=w.get_wm_name()
        kids=[c.get_wm_name() for c in w.query_tree().children]
        out.append((w,g.x,g.y,g.width,g.height,n))
    return out
c=sys.argv[1]
if c=='list':
    for w,x,y,W,H,n in wins(): print(hex(w.id),x,y,W,H,n)
elif c=='move':
    w=d.create_resource_object('window',int(sys.argv[2],16)); w.configure(x=int(sys.argv[3]),y=int(sys.argv[4]),stack_mode=X.Above); d.sync()
elif c=='focus':
    w=d.create_resource_object('window',int(sys.argv[2],16)); w.set_input_focus(X.RevertToParent,X.CurrentTime); d.sync()
elif c=='click':
    x,y=int(sys.argv[2]),int(sys.argv[3]); xtest.fake_input(d,X.MotionNotify,x=x,y=y); d.sync(); time.sleep(.15)
    xtest.fake_input(d,X.ButtonPress,1); d.sync(); time.sleep(.08); xtest.fake_input(d,X.ButtonRelease,1); d.sync()
