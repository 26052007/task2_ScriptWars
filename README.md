# PixelReplay

PixelReplay is a 16 by 16 pixel art editor built with plain HTML, CSS and JavaScript. You paint on a grid of divs, undo and redo your work, and play the whole session back from a blank board at 1x, 2x or 4x. It was built for Task 02 of Script Wars 2026.

Live demo: https://task2-scriptwars.pages.dev

![PixelReplay with a finished drawing](screenshot.heic)

## What it does

You can paint by clicking or by dragging across the grid, pick from 16 preset colours or choose your own with the colour input, erase, and flood fill a region. Undo and redo work from the buttons or with Ctrl+Z and Ctrl+Y (Cmd on a Mac). One drag is one undo step, and painting something new after an undo throws away the redo history. Clear Board wipes the canvas but is itself an undo step, so it can be taken back. Export PNG saves the current drawing as a 512 by 512 image.

The drawing, the undo and redo stacks and the replay log are saved to localStorage after every action, so a refresh brings everything back, including the ability to undo.

The editor itself is made of divs and CSS Grid. The only canvas in the project is a throwaway one created inside `exportPng()` to produce the PNG file.

## Files

There are five files, all in the same folder with no subfolders.

`index.html` holds the page structure and the toolbar controls. `style.css` has the layout and the visual design. `script.js` has all the behaviour. `screenshot.png` is the image used above, and this file is `README.md`. Nothing is installed or built, so opening `index.html` in a browser is enough to run it.

## How it is put together

The board is stored in `cells`, an array of 256 entries. Each entry is either a hex colour string or `null` for an empty cell. The 256 divs in the grid are only a view of that array, and `paintCell(i)` copies one entry onto its div.

A single set of pointer listeners sits on the grid container. There are no listeners on individual cells. When a pointer event arrives, `indexFromEvent()` works out which cell was hit from the pointer position and the size of the grid. On pointer down the grid captures the pointer with `setPointerCapture`, which is what lets a stroke end cleanly when the mouse is released outside the grid. `pointerup`, `pointercancel`, `lostpointercapture` and a window `blur` all call `finishStroke()`, and that function does nothing if there is no stroke in progress.

Undo and redo use two arrays of actions, `undoStack` and `redoStack`. An action looks like this:

```js
{ kind: 'paint', changes: [[index, before, after], ...] }
```

Undo walks the changes and writes each `before` value back. Redo does the same with `after`. Every action is pushed through `commit()`, which empties `redoStack`.

The replay uses a different structure, `actionLog`. It is append-only and every entry looks like `{ kind, changes: [[index, color], ...] }`. Undo and redo never touch it. A replay flattens the log into a list of single cell steps and walks through it with `requestAnimationFrame`. At 1x each step takes between 8 and 80 milliseconds, chosen so that a long session lasts about ten seconds. The speed buttons divide that interval by 2 or 4.

## Questions

**Question 01.** When I drag across 5 cells in one go, what exact data are you pushing to undoStack? And if my mouse moves over the same cell twice during that drag, how do you make sure you don't overwrite its original color?

A drag pushes exactly one object, and it is pushed when the pointer is released, not on every cell. While the pointer is down, `pointerdown` creates a `stroke` object with an empty `changes` array and a `seen` Set. Each cell the pointer crosses goes through `addToStroke(i)`. For a five cell drag, the object that ends up on `undoStack` has the kind `paint` and a `changes` array of five entries, each one `[index, before, after]`. Here `before` is whatever was in `cells[i]` at the moment the stroke first touched it, and `after` is the selected colour, or `null` for the eraser.

The original colour is protected by the `seen` Set. The first time a stroke reaches a cell, the index is added to the Set and the before value is recorded. If the pointer comes back over the same cell, `addToStroke` finds the index in the Set and returns without doing anything, so the recorded `before` is never replaced by a value the stroke itself wrote. Cells that already hold the colour being painted are skipped as well, so a stroke never records a change that is not a change. `pointermove` also fills in the cells between two events with a line walk, so a fast drag does not leave holes in the stroke.

**Question 02.** For the replay feature, are you reading from undoStack or a separate log? Show me what happens in your code if I change the speed or hit Clear Board while a replay is running.

The replay reads from a separate log, `actionLog`. It is not the undo stack. Every time `commit()` is called it appends a copy of the action to the log, and undo and redo leave the log alone. That means a stroke you painted and then undid is still replayed, because the replay shows what you did in order and not only what survived. When the replay ends, `endReplay()` calls `renderBoard()`, which redraws the board from `cells`, so the canvas goes back to your real current drawing. The replay itself only changes the divs through `paintCell(i, value)` and never writes to `cells`, so nothing about the real state can be damaged by it.

Changing the speed is safe at any time because the speed is not captured when the replay starts. The loop reads the shared `speed` variable on every frame:

```js
const delay = r.base / speed;
while (r.pos < r.steps.length && r.acc >= delay) {
  // draw the next step
}
```

Clicking 2x or 4x only sets `speed`, and the very next frame uses the new delay. The playback position does not move or restart.

Clear Board is blocked in three places while a replay runs. `startReplay()` sets the `replay` object, and `refresh()` then disables every control marked `data-lock`, including the palette, the tools and the colour input. It also disables the Clear Board, Undo, Redo and Export buttons. Even if a click got through somehow, the functions check for it themselves:

```js
function clearBoard() {
  if (replay || stroke) return;
  ...
}
```

The same early return is at the top of `undo()`, `redo()`, `exportPng()` and the grid's `pointerdown` handler, and the keyboard shortcuts go through `undo()` and `redo()`, so Ctrl+Z is ignored too. The only controls that stay active are the speed buttons and the Stop button. Stop calls `endReplay(false)`, which cancels the animation frame, clears the `replay` object, and restores the board from `cells`.

## Running it

Open `index.html` in a browser. To host it, upload all five files to a GitHub repository and point Cloudflare Pages at it with no build command and the repository root as the output directory.
