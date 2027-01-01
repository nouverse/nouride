/**
 * Messages drawn above what a reader is looking at, without moving it: the browser keeps the distance from the top, so
 * with thirty turns put in there, what was being read was thirty turns further down.
 *
 * A class, for the one thing only a class is told: the moment before the page changes, when where things stand can still
 * be looked up. Some browsers keep a place of their own, and where one has, nothing is left to move here.
 */

import { Component, type ReactNode, type RefObject } from "react";

interface Props {
  /** What scrolls. */
  box: RefObject<HTMLElement | null>;
  /** What stands first in it: another one there is something drawn, or taken away, above the reader. */
  first: string;
  /** The view was moved here, not by its reader. */
  onKept: () => void;
  children: ReactNode;
}

interface Place {
  message: Element;
  top: number;
}

/** The first message with any of it in view, and where it stands: the last one, where a strip under them fills the view. */
function placeIn(box: HTMLElement | null): Place | null {
  const edge = box?.getBoundingClientRect().top ?? 0;
  const messages = [...(box?.querySelectorAll("[data-message]") ?? [])];
  const message = messages.find((one) => one.getBoundingClientRect().bottom > edge) ?? messages.at(-1);
  return message ? { message, top: message.getBoundingClientRect().top } : null;
}

export class KeepsPlace extends Component<Props> {
  override getSnapshotBeforeUpdate(was: Props): Place | null {
    return was.first === this.props.first ? null : placeIn(this.props.box.current);
  }

  override componentDidUpdate(_was: Props, _state: unknown, place: Place | null): void {
    const box = this.props.box.current;
    if (!box || !place?.message.isConnected) return;
    box.scrollTop += place.message.getBoundingClientRect().top - place.top;
    this.props.onKept();
  }

  override render(): ReactNode {
    return this.props.children;
  }
}
