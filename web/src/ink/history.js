import { db } from '../db/schema';
const MAX = 120;
class History {
    undoStack = [];
    redoStack = [];
    listeners = new Set();
    subscribe(fn) {
        this.listeners.add(fn);
        return () => {
            this.listeners.delete(fn);
        };
    }
    emit() {
        this.listeners.forEach(fn => fn());
    }
    get canUndo() {
        return this.undoStack.length > 0;
    }
    get canRedo() {
        return this.redoStack.length > 0;
    }
    push(entry) {
        this.undoStack.push(entry);
        if (this.undoStack.length > MAX)
            this.undoStack.shift();
        this.redoStack = [];
        this.emit();
    }
    clear() {
        this.undoStack = [];
        this.redoStack = [];
        this.emit();
    }
    async apply(entry, reverse) {
        switch (entry.kind) {
            case 'strokes.add':
                if (reverse)
                    await db.strokes.bulkDelete(entry.strokes.map(s => s.id));
                else
                    await db.strokes.bulkPut(entry.strokes);
                break;
            case 'strokes.remove':
                if (reverse)
                    await db.strokes.bulkPut(entry.strokes);
                else
                    await db.strokes.bulkDelete(entry.strokes.map(s => s.id));
                break;
            case 'strokes.update':
                await db.strokes.bulkPut(reverse ? entry.before : entry.after);
                break;
            case 'items.add':
                if (reverse)
                    await db.items.bulkDelete(entry.items.map(i => i.id));
                else
                    await db.items.bulkPut(entry.items);
                break;
            case 'items.remove':
                if (reverse)
                    await db.items.bulkPut(entry.items);
                else
                    await db.items.bulkDelete(entry.items.map(i => i.id));
                break;
            case 'items.update':
                await db.items.bulkPut(reverse ? entry.before : entry.after);
                break;
        }
    }
    async undo() {
        const entry = this.undoStack.pop();
        if (!entry)
            return;
        await this.apply(entry, true);
        this.redoStack.push(entry);
        this.emit();
    }
    async redo() {
        const entry = this.redoStack.pop();
        if (!entry)
            return;
        await this.apply(entry, false);
        this.undoStack.push(entry);
        this.emit();
    }
}
export const history = new History();
