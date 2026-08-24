import { db } from '../db/schema'
import { forget, remember } from '../db/repo'
import type { PageItem, Stroke } from '../types'

/** Undo entries carry the full before/after rows, so redo is symmetric and we
 *  never have to replay drawing maths to get back to a known state. */
type Entry =
  | { kind: 'strokes.add'; strokes: Stroke[] }
  | { kind: 'strokes.remove'; strokes: Stroke[] }
  | { kind: 'strokes.update'; before: Stroke[]; after: Stroke[] }
  | { kind: 'items.add'; items: PageItem[] }
  | { kind: 'items.remove'; items: PageItem[] }
  | { kind: 'items.update'; before: PageItem[]; after: PageItem[] }
  // Moving or resizing a lasso selection touches ink and items at once, and it
  // is one action to whoever did it. Pushing a stroke entry and an item entry
  // instead made it two: the first undo put the shapes back and left the
  // handwriting shrunk, which reads as undo being broken rather than partial.
  | { kind: 'selection.update'; strokes?: { before: Stroke[]; after: Stroke[] }; items?: { before: PageItem[]; after: PageItem[] } }
  // A paste puts ink and items down together and is one action, so undoing it
  // has to take all of it away in one step.
  | { kind: 'selection.add'; strokes?: Stroke[]; items?: PageItem[] }

const MAX = 120

class History {
  private undoStack: Entry[] = []
  private redoStack: Entry[] = []
  private listeners = new Set<() => void>()

  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  private emit() {
    this.listeners.forEach(fn => fn())
  }

  get canUndo() {
    return this.undoStack.length > 0
  }

  get canRedo() {
    return this.redoStack.length > 0
  }

  push(entry: Entry) {
    this.undoStack.push(entry)
    if (this.undoStack.length > MAX) this.undoStack.shift()
    this.redoStack = []
    this.emit()
  }

  clear() {
    this.undoStack = []
    this.redoStack = []
    this.emit()
  }

  private async apply(entry: Entry, reverse: boolean) {
    switch (entry.kind) {
      // Undo and redo delete and restore rows just as the tools do, so each
      // one has to move the tombstone with it. Undoing an erase that leaves the
      // tombstone behind means the next pull refuses to restore ink that is
      // alive again on this device.
      case 'strokes.add':
        if (reverse) {
          await db.strokes.bulkDelete(entry.strokes.map(s => s.id))
          await forget('strokes', entry.strokes.map(s => s.id))
        } else {
          await db.strokes.bulkPut(entry.strokes)
          await remember('strokes', entry.strokes.map(s => s.id))
        }
        break
      case 'strokes.remove':
        if (reverse) {
          await db.strokes.bulkPut(entry.strokes)
          await remember('strokes', entry.strokes.map(s => s.id))
        } else {
          await db.strokes.bulkDelete(entry.strokes.map(s => s.id))
          await forget('strokes', entry.strokes.map(s => s.id))
        }
        break
      case 'strokes.update':
        await db.strokes.bulkPut(reverse ? entry.before : entry.after)
        break
      case 'items.add':
        if (reverse) {
          await db.items.bulkDelete(entry.items.map(i => i.id))
          await forget('items', entry.items.map(i => i.id))
        } else {
          await db.items.bulkPut(entry.items)
          await remember('items', entry.items.map(i => i.id))
        }
        break
      case 'items.remove':
        if (reverse) {
          await db.items.bulkPut(entry.items)
          await remember('items', entry.items.map(i => i.id))
        } else {
          await db.items.bulkDelete(entry.items.map(i => i.id))
          await forget('items', entry.items.map(i => i.id))
        }
        break
      case 'items.update':
        await db.items.bulkPut(reverse ? entry.before : entry.after)
        break
      case 'selection.update':
        if (entry.strokes) await db.strokes.bulkPut(reverse ? entry.strokes.before : entry.strokes.after)
        if (entry.items) await db.items.bulkPut(reverse ? entry.items.before : entry.items.after)
        break
      case 'selection.add':
        if (reverse) {
          if (entry.strokes) {
            await db.strokes.bulkDelete(entry.strokes.map(v => v.id))
            await forget('strokes', entry.strokes.map(v => v.id))
          }
          if (entry.items) {
            await db.items.bulkDelete(entry.items.map(v => v.id))
            await forget('items', entry.items.map(v => v.id))
          }
        } else {
          if (entry.strokes) {
            await db.strokes.bulkPut(entry.strokes)
            await remember('strokes', entry.strokes.map(v => v.id))
          }
          if (entry.items) {
            await db.items.bulkPut(entry.items)
            await remember('items', entry.items.map(v => v.id))
          }
        }
        break
    }
  }

  async undo() {
    const entry = this.undoStack.pop()
    if (!entry) return
    await this.apply(entry, true)
    this.redoStack.push(entry)
    this.emit()
  }

  async redo() {
    const entry = this.redoStack.pop()
    if (!entry) return
    await this.apply(entry, false)
    this.undoStack.push(entry)
    this.emit()
  }
}

export const history = new History()
