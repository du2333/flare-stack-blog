// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createInPageDragTracker,
  externalDropFiles,
  trackInPageDrags,
  useExternalFileDrop,
} from "./use-external-file-drop";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const file = new File(["x"], "a.png", { type: "image/png" });
const withFiles = { dataTransfer: { types: ["Files"], files: [file] } };
const withPicture = {
  dataTransfer: {
    types: ["text/uri-list", "text/html", "Files"],
    files: [file],
  },
};

describe("createInPageDragTracker", () => {
  const setup = () => {
    const target = new EventTarget();
    const tracker = createInPageDragTracker(target);
    const send = (type: string, cancel = false) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      if (cancel) event.preventDefault();
      target.dispatchEvent(event);
      return event;
    };
    return { tracker, send };
  };

  it("is on from dragstart until the drag ends", () => {
    const { tracker, send } = setup();
    expect(tracker.inPage()).toBe(false);
    send("dragstart");
    expect(tracker.inPage()).toBe(true);
    send("dragend");
    expect(tracker.inPage()).toBe(false);
  });

  it("comes down when the drag ends outside the window", () => {
    // The browser sends dragend to the source and no drop anywhere.
    const { tracker, send } = setup();
    send("dragstart");
    vi.runAllTimers();
    send("dragend");
    expect(tracker.inPage()).toBe(false);
  });

  it("comes down when the drag is cancelled with Escape", () => {
    // Escape ends the drag the same way: a dragend and no drop.
    const { tracker, send } = setup();
    send("dragstart");
    send("dragleave");
    send("dragend");
    expect(tracker.inPage()).toBe(false);
  });

  it("comes down on a drop elsewhere in the page, even without a dragend", () => {
    const { tracker, send } = setup();
    send("dragstart");
    send("drop");
    expect(tracker.inPage()).toBe(false);
  });

  it("comes down at the next pointerdown when the source left the page mid-drag", () => {
    // A removed source gets no dragend; the drop was outside the window.
    const { tracker, send } = setup();
    send("dragstart");
    expect(tracker.inPage()).toBe(true);
    send("pointerdown");
    expect(tracker.inPage()).toBe(false);
  });

  it("does not stay on for a dragstart that a handler cancelled", () => {
    // No drag begins, so no dragend will come.
    const { tracker, send } = setup();
    send("dragstart", true);
    vi.runAllTimers();
    expect(tracker.inPage()).toBe(false);
  });

  it("stops listening once disposed", () => {
    const { tracker, send } = setup();
    tracker.dispose();
    send("dragstart");
    expect(tracker.inPage()).toBe(false);
  });
});

describe("externalDropFiles", () => {
  it("hands over the files of a drag from outside", () => {
    expect(externalDropFiles(withFiles, () => false)).toEqual([file]);
  });

  it("takes a picture dragged from another window or tab for files too", () => {
    expect(externalDropFiles(withPicture, () => false)).toEqual([file]);
  });

  it("takes a drag that began in this page for nothing", () => {
    expect(externalDropFiles(withPicture, () => true)).toBeNull();
  });

  it("takes a drag without files, or without data, for nothing", () => {
    expect(
      externalDropFiles({ dataTransfer: { types: ["text/plain"], files: [] } }),
    ).toBeNull();
    expect(externalDropFiles({ dataTransfer: null })).toBeNull();
    expect(
      externalDropFiles({ dataTransfer: { types: ["Files"], files: [] } }),
    ).toBeNull();
  });
});

describe("trackInPageDrags", () => {
  it("shares one tracker between zones and releases it with the last one", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const first = trackInPageDrags();
    const second = trackInPageDrags();
    const added = add.mock.calls.length;
    expect(added).toBe(4);
    first();
    first();
    expect(remove).not.toHaveBeenCalled();
    second();
    expect(remove.mock.calls.length).toBe(4);
  });
});

describe("useExternalFileDrop", () => {
  const onFiles = vi.fn();

  function Zone({ dropEffect }: { dropEffect?: "copy" | "none" }) {
    const { dropping, handlers } = useExternalFileDrop(onFiles, { dropEffect });
    return createElement(
      "div",
      null,
      createElement("img", { alt: "in page", src: "/a.jpg" }),
      createElement(
        "section",
        { "aria-label": "zone", "data-dropping": dropping, ...handlers },
        createElement("span", null, "inside"),
      ),
      createElement("p", null, "elsewhere"),
    );
  }
  const zone = () => screen.getByLabelText("zone");
  const dropping = () => zone().getAttribute("data-dropping");

  beforeEach(() => {
    onFiles.mockReset();
  });

  it("highlights and takes files dragged in from outside", () => {
    render(createElement(Zone));
    fireEvent.dragEnter(zone(), withFiles);
    expect(dropping()).toBe("true");
    expect(fireEvent.dragOver(zone(), withFiles)).toBe(false);
    expect(fireEvent.drop(zone(), withFiles)).toBe(false);
    expect(onFiles).toHaveBeenCalledWith([file]);
    expect(dropping()).toBe("false");
  });

  it("counts the children it is dragged over", () => {
    render(createElement(Zone));
    const child = screen.getByText("inside");
    fireEvent.dragEnter(zone(), withFiles);
    fireEvent.dragEnter(child, withFiles);
    fireEvent.dragLeave(zone(), withFiles);
    expect(dropping()).toBe("true");
    fireEvent.dragLeave(child, withFiles);
    expect(dropping()).toBe("false");
  });

  it("shows the cursor the box asks for", () => {
    render(createElement(Zone, { dropEffect: "none" }));
    const dataTransfer = { ...withFiles.dataTransfer, dropEffect: "copy" };
    fireEvent.dragOver(zone(), { dataTransfer });
    expect(dataTransfer.dropEffect).toBe("none");
  });

  it("leaves a picture dragged from this page entirely alone", () => {
    render(createElement(Zone));
    fireEvent.dragStart(screen.getByAltText("in page"), withPicture);

    // Not highlighted, and the browser's default for the drag stays.
    expect(fireEvent.dragEnter(zone(), withPicture)).toBe(true);
    expect(dropping()).toBe("false");
    expect(fireEvent.dragOver(zone(), withPicture)).toBe(true);
    expect(fireEvent.dragLeave(zone(), withPicture)).toBe(true);
    expect(fireEvent.drop(zone(), withPicture)).toBe(true);
    expect(onFiles).not.toHaveBeenCalled();
  });

  // Each way the page's own drag can end, then files from outside.
  const outsideAfter = (end: () => void) => {
    render(createElement(Zone));
    fireEvent.dragStart(screen.getByAltText("in page"), withPicture);
    fireEvent.dragEnter(zone(), withPicture);
    expect(dropping()).toBe("false");
    end();
    fireEvent.dragEnter(zone(), withFiles);
    expect(dropping()).toBe("true");
    fireEvent.drop(zone(), withFiles);
    expect(onFiles).toHaveBeenCalledWith([file]);
  };

  it("takes files from outside after a drag ended outside the window", () => {
    outsideAfter(() => {
      fireEvent.dragLeave(zone(), withPicture);
      fireEvent.dragEnd(screen.getByAltText("in page"), withPicture);
    });
  });

  it("takes files from outside after a drag cancelled with Escape", () => {
    outsideAfter(() => {
      fireEvent.keyDown(document.body, { key: "Escape" });
      fireEvent.dragEnd(screen.getByAltText("in page"), withPicture);
    });
  });

  it("takes files from outside after a drag dropped elsewhere in the page", () => {
    outsideAfter(() => {
      // Dropped on the box (ignored) and nowhere else, and no dragend came.
      fireEvent.drop(screen.getByText("elsewhere"), withPicture);
    });
  });

  it("takes files from outside after the source left the page mid-drag", () => {
    outsideAfter(() => {
      fireEvent.pointerDown(document.body);
    });
  });
});
