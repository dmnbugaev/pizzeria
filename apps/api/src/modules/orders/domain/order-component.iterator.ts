import type { OrderComponent } from './order-component.js';

/** Concrete pre-order depth-first iterator. The optional root also supports an empty traversal. */
export class OrderComponentIterator implements IterableIterator<OrderComponent> {
  private readonly stack: OrderComponent[] = [];

  public constructor(root?: OrderComponent) {
    if (root !== undefined) {
      this.stack.push(root);
    }
  }

  public next(): IteratorResult<OrderComponent> {
    const current = this.stack.pop();
    if (current === undefined) {
      return { done: true, value: undefined };
    }

    if (current.isComposite) {
      const children = current.children;
      for (let index = children.length - 1; index >= 0; index -= 1) {
        const child = children[index];
        if (child !== undefined) {
          this.stack.push(child);
        }
      }
    }

    return { done: false, value: current };
  }

  public [Symbol.iterator](): IterableIterator<OrderComponent> {
    return this;
  }
}
