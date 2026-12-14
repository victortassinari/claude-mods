#!/usr/bin/env python3
"""Floating thumbnail for macOS and Linux (Windows and WSL use window.ps1).

Follows <root>/list.js. Needs tkinter; with Pillow it also shows JPEG and WebP and zooms smoothly.
Usage: window.py <root> [--shot file.png]
"""
import fcntl
import json
import os
import re
import subprocess
import sys
import tkinter as tk

try:
    from PIL import Image, ImageTk
except ImportError:
    Image = None

WIDTH, HEIGHT, MAX_ZOOM = 340, 260, 16.0
MAC = sys.platform == "darwin"
BACK, BAR, TEXT = "#111111", "#262626", "#dddddd"


def screen_area(window):
    """Right and bottom edges of the primary monitor; the whole screen when unknown.

    On Linux, Tk reports all monitors as one rectangle, whose corner may fall outside every monitor.
    """
    if not MAC:
        try:
            listing = subprocess.run(["xrandr", "--query"], capture_output=True, text=True, timeout=3).stdout
            found = re.search(r" primary (\d+)x(\d+)\+(\d+)\+(\d+)", listing)
            if found:
                width, height, x, y = map(int, found.groups())
                return x + width, y + height
        except (OSError, subprocess.SubprocessError):
            pass
    return window.winfo_screenwidth(), window.winfo_screenheight()


class Peek:
    def __init__(self, root_folder):
        self.folder = root_folder
        self.images, self.index, self.seen = [], 0, None
        self.picture = self.shown = None
        self.zoom, self.x, self.y = 1.0, 0.0, 0.0
        self.press = None

        self.tk = tk.Tk()
        self.tk.title("What Claude saw")
        # macOS keeps its title bar: a borderless Tk window misbehaves there.
        if not MAC:
            self.tk.overrideredirect(True)
        self.tk.attributes("-topmost", True)
        right, bottom = screen_area(self.tk)
        left, top = right - WIDTH - 12, bottom - HEIGHT - 60
        self.tk.geometry(f"{WIDTH}x{HEIGHT}+{left}+{top}")
        self.tk.configure(bg="#d97757", padx=1, pady=1)

        header = tk.Frame(self.tk, bg=BAR)
        header.pack(side="top", fill="x")
        self.counter = tk.Label(header, bg=BAR, fg=TEXT, padx=8)
        self.counter.pack(side="left")
        for label, action in (("\u2715", self.tk.destroy), ("\u203a", self.newer), ("\u2039", self.older)):
            button = tk.Label(header, text=label, bg=BAR, fg="white", padx=9, pady=3, cursor="hand2")
            button.pack(side="right")
            button.bind("<Button-1>", lambda _e, run=action: run())
        for widget in (header, self.counter):
            widget.bind("<Button-1>", self.grab)
            widget.bind("<B1-Motion>", self.move)

        self.caption = tk.Label(self.tk, bg=BAR, fg="#aaaaaa", anchor="w", padx=8, font=("TkDefaultFont", 8))
        self.caption.pack(side="bottom", fill="x")
        self.canvas = tk.Canvas(self.tk, bg=BACK, highlightthickness=0, cursor="hand2")
        self.canvas.pack(fill="both", expand=True)

        self.canvas.bind("<MouseWheel>", lambda e: self.zoom_at(e, 1.25 if e.delta > 0 else 0.8))
        self.canvas.bind("<Button-4>", lambda e: self.zoom_at(e, 1.25))
        self.canvas.bind("<Button-5>", lambda e: self.zoom_at(e, 0.8))
        self.canvas.bind("<Button-1>", self.down)
        self.canvas.bind("<B1-Motion>", self.drag)
        self.canvas.bind("<ButtonRelease-1>", self.up)
        for right in ("<Button-2>", "<Button-3>"):
            self.canvas.bind(right, lambda _e: self.reset())
        self.canvas.bind("<Configure>", lambda _e: self.draw())

    # window dragging
    def grab(self, event):
        self.offset = (event.x_root - self.tk.winfo_x(), event.y_root - self.tk.winfo_y())

    def move(self, event):
        self.tk.geometry(f"+{event.x_root - self.offset[0]}+{event.y_root - self.offset[1]}")

    # history
    def older(self):
        if self.index < len(self.images) - 1:
            self.index += 1
            self.load()

    def newer(self):
        if self.index > 0:
            self.index -= 1
            self.load()

    def path(self):
        return os.path.join(self.folder, *self.images[self.index].split("/"))

    def count(self):
        total = len(self.images)
        self.counter.config(text=f"Claude saw  {total - self.index}/{total}")

    def load(self):
        self.zoom, self.x, self.y = 1.0, 0.0, 0.0
        self.count()
        self.caption.config(text=os.path.basename(self.path()))
        try:
            if Image:
                with Image.open(self.path()) as opened:
                    self.picture = opened.convert("RGBA")
            else:
                self.picture = tk.PhotoImage(file=self.path())
        except Exception:
            self.picture = None
        self.draw()

    def poll(self):
        try:
            with open(os.path.join(self.folder, "list.js"), encoding="utf-8-sig") as handle:
                text = handle.read()
            if text != self.seen:
                images = json.loads(text.split("=", 1)[1])
                viewing = self.images[self.index] if self.images else None
                self.seen, self.images = text, images
                # While zoomed you are inspecting: the image stays, only the counter changes.
                if self.zoom > 1 and viewing in images:
                    self.index = images.index(viewing)
                    self.count()
                elif images:
                    self.index = 0
                    self.load()
        except (OSError, ValueError, IndexError):
            pass
        self.tk.after(1000, self.poll)

    # drawing: only the visible part of the image is resized
    def fit(self):
        width, height = max(self.canvas.winfo_width(), 2), max(self.canvas.winfo_height(), 2)
        if Image and self.picture:
            size = self.picture.size
        else:
            size = (self.picture.width(), self.picture.height())
        return width, height, min(width / size[0], height / size[1]), size

    def draw(self):
        self.canvas.delete("all")
        width, height = max(self.canvas.winfo_width(), 2), max(self.canvas.winfo_height(), 2)
        if self.picture is None:
            self.canvas.create_text(width / 2, height / 2, fill=TEXT, text="Click to open (preview needs Pillow)")
            return
        width, height, base, (w, h) = self.fit()
        if not Image:
            step = max(1, -(-w // width), -(-h // height))
            self.shown = self.picture.subsample(step)
            self.canvas.create_image(width / 2, height / 2, image=self.shown)
            return
        scale = base * self.zoom
        left = (width - w * scale) / 2 + self.x
        top = (height - h * scale) / 2 + self.y
        box = (max(0, int(-left / scale)), max(0, int(-top / scale)),
               min(w, int((width - left) / scale) + 1), min(h, int((height - top) / scale) + 1))
        if box[2] <= box[0] or box[3] <= box[1]:
            return
        size = (max(1, round((box[2] - box[0]) * scale)), max(1, round((box[3] - box[1]) * scale)))
        self.shown = ImageTk.PhotoImage(self.picture.crop(box).resize(size, Image.LANCZOS))
        self.canvas.create_image(left + box[0] * scale, top + box[1] * scale, image=self.shown, anchor="nw")

    def reset(self):
        self.zoom, self.x, self.y = 1.0, 0.0, 0.0
        self.draw()

    def zoom_at(self, event, factor):
        if not Image or self.picture is None:
            return
        new = min(MAX_ZOOM, self.zoom * factor)
        if new <= 1.01:
            self.reset()
            return
        # Keep the point under the mouse where it is.
        ratio = new / self.zoom
        dx, dy = event.x - self.canvas.winfo_width() / 2, event.y - self.canvas.winfo_height() / 2
        self.x, self.y = dx - (dx - self.x) * ratio, dy - (dy - self.y) * ratio
        self.zoom = new
        self.draw()

    # a click without dragging opens the image full size
    def down(self, event):
        self.press = (event.x, event.y, False)

    def drag(self, event):
        if not self.press:
            return
        x, y, dragged = self.press
        if not dragged and abs(event.x - x) + abs(event.y - y) < 4:
            return
        if self.zoom > 1:
            self.x += event.x - x
            self.y += event.y - y
            self.draw()
        self.press = (event.x, event.y, True)

    def up(self, _event):
        if self.press and not self.press[2] and self.images:
            subprocess.Popen(["open" if MAC else "xdg-open", self.path()])
        self.press = None


def main():
    folder = sys.argv[1]
    shot = sys.argv[3] if len(sys.argv) > 3 and sys.argv[2] == "--shot" else None
    os.makedirs(folder, exist_ok=True)
    lock = open(os.path.join(folder, ".window.lock"), "w")
    if not shot:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return  # a window is already open
    peek = Peek(folder)
    peek.poll()
    if shot:
        def capture():
            # Always close, even if the grab fails (XWayland refuses it): never hang a self-check.
            try:
                from PIL import ImageGrab
                peek.zoom_at(type("Point", (), {"x": 100, "y": 80})(), 3)
                peek.tk.update()
                x, y = peek.tk.winfo_rootx(), peek.tk.winfo_rooty()
                ImageGrab.grab(bbox=(x, y, x + WIDTH, y + HEIGHT), xdisplay=os.environ.get("DISPLAY")).save(shot)
            finally:
                peek.tk.destroy()

        peek.tk.after(1500, capture)
    peek.tk.mainloop()


if __name__ == "__main__":
    main()
