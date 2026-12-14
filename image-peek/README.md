# image-peek

Keeps every image Claude sees (files it reads, screenshots from browser and other tools, images you paste) and shows
it in a floating thumbnail in the screen corner, without taking focus from the terminal.

Runs on Windows and WSL (both use the same folder and the same window). On macOS and plain Linux it does nothing.

## Install

```
/plugin install image-peek --marketplace victortassinari/claude-mods
```

## Thumbnail

| You do | It does |
|---|---|
| scroll the wheel | zooms at the mouse position |
| drag the image | pans |
| right click | resets the zoom |
| click without dragging | opens full size in the Windows viewer |
| arrows | previous and next images |
| drag the top bar | moves the window |
| ✕ | closes (it comes back with the next image) |

## Commands

- `/peek`: opens the latest image; `/peek 3`: the third most recent
- `/peek off`: turns the thumbnail off (handy when screen sharing); `/peek on` turns it back; `/peek window` shows it again
- `/peek gallery`: all of them in the browser; `/peek folder`: the folder

## Privacy

Images stay **on your computer only**, in `%USERPROFILE%\.claude\image-peek`, one folder per day, and are **never
deleted automatically**. They may contain passwords or customer data that showed up on screen: delete the folder whenever you like.

## Develop

```
claude plugin validate image-peek
claude plugin test image-peek
```
