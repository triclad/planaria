# Centres the system's questions the moment they appear, as a window manager would.
from Xlib import X, display
d=display.Display(); r=d.screen().root; r.change_attributes(event_mask=X.SubstructureNotifyMask)
while True:
    e=d.next_event()
    if e.type in (X.CreateNotify,X.ConfigureNotify,X.MapNotify):
        try:
            w=e.window; g=w.get_geometry()
            if 500<g.width<1700 and 150<g.height<900 and (g.x,g.y)==(0,0): w.configure(x=(2560-g.width)//2,y=420); d.sync()
        except Exception: pass
