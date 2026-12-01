import React from "react";
import { vi } from "vitest";

import { KEYS, arrayToMap, cloneJSON } from "@excalidraw/common";
import { pointFrom, pointRotateRads } from "@excalidraw/math";

import { Excalidraw, exportScene } from "@excalidraw/excalidraw";
import {
  actionFlipHorizontal,
  actionFlipVertical,
  actionToggleCropEditor,
} from "@excalidraw/excalidraw/actions";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { Keyboard, Pointer, UI } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  act,
  fireEvent,
  GlobalTestState,
  render,
  unmountComponent,
} from "@excalidraw/excalidraw/tests/test-utils";

import type { Radians } from "@excalidraw/math";
import type { NormalizedZoomValue } from "@excalidraw/excalidraw/types";

import {
  cropElement,
  getFlipAdjustedCropPosition,
  getUncroppedImageElement,
  getUncroppedWidthAndHeight,
  uncropElementSides,
} from "../src/cropElement";
import { duplicateElement } from "../src/duplicate";

import type {
  ExcalidrawImageElement,
  ImageCrop,
  NonDeleted,
} from "../src/types";

const { h } = window;
const mouse = new Pointer("mouse");

beforeEach(async () => {
  unmountComponent();

  mouse.reset();
  localStorage.clear();
  sessionStorage.clear();
  vi.clearAllMocks();

  Object.assign(document, {
    elementFromPoint: () => GlobalTestState.canvas,
  });
  await render(<Excalidraw autoFocus={true} handleKeyboardGlobally={true} />);
  API.setAppState({
    zoom: {
      value: 1 as NormalizedZoomValue,
    },
  });

  const image = API.createElement({ type: "image", width: 200, height: 100 });
  API.setElements([image]);
  API.setAppState({
    selectedElementIds: {
      [image.id]: true,
    },
  });
});

const generateRandomNaturalWidthAndHeight = (image: ExcalidrawImageElement) => {
  const initialWidth = image.width;
  const initialHeight = image.height;

  const scale = 1 + Math.random() * 5;

  return {
    naturalWidth: initialWidth * scale,
    naturalHeight: initialHeight * scale,
  };
};

const compareCrops = (cropA: ImageCrop, cropB: ImageCrop) => {
  (Object.keys(cropA) as [keyof ImageCrop]).forEach((key) => {
    const propA = cropA[key];
    const propB = cropB[key];

    expect(propA as number).toBeCloseTo(propB as number);
  });
};

describe("Enter and leave the crop editor", () => {
  it("enter the editor by double clicking", () => {
    const image = h.elements[0];
    expect(h.state.croppingElementId).toBe(null);
    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).not.toBe(null);
    expect(h.state.croppingElementId).toBe(image.id);
  });

  it("enter the editor by pressing enter", () => {
    const image = h.elements[0];
    expect(h.state.croppingElementId).toBe(null);
    Keyboard.keyDown(KEYS.ENTER);
    expect(h.state.croppingElementId).not.toBe(null);
    expect(h.state.croppingElementId).toBe(image.id);
  });

  it("leave the editor by clicking outside", () => {
    const image = h.elements[0];
    Keyboard.keyDown(KEYS.ENTER);
    expect(h.state.croppingElementId).not.toBe(null);

    mouse.click(image.x - 20, image.y - 20);
    expect(h.state.croppingElementId).toBe(null);
  });

  it("leave the editor by pressing escape", () => {
    const image = h.elements[0];
    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).not.toBe(null);

    Keyboard.keyDown(KEYS.ESCAPE);
    expect(h.state.croppingElementId).toBe(null);
  });

  it("leave the editor by clicking where the rotation handle would be", () => {
    const image = h.elements[0];
    Keyboard.keyDown(KEYS.ENTER);

    // (the editor draws no rotation handle)
    mouse.clickAt(image.x + image.width / 2, image.y - 16);

    expect(h.state.croppingElementId).toBe(null);
  });

  it("stay in the editor on shift-clicking the image", () => {
    const image = h.elements[0];
    Keyboard.keyDown(KEYS.ENTER);

    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.clickAt(image.x + 50, image.y + 50);
    });

    expect(h.state.croppingElementId).toBe(image.id);
    expect(h.state.selectedElementIds).toEqual({ [image.id]: true });
  });

  it("stay in the editor on clicking a crop handle", () => {
    const image = h.elements[0];
    Keyboard.keyDown(KEYS.ENTER);

    // the east handle
    mouse.clickAt(image.x + image.width, image.y + image.height / 2);

    expect(h.state.croppingElementId).toBe(image.id);
  });
});

describe("Crop an image", () => {
  it("Cropping changes the dimension", async () => {
    const image = h.elements[0] as ExcalidrawImageElement;

    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    UI.crop(image, "w", naturalWidth, naturalHeight, [initialWidth / 2, 0]);

    expect(image.width).toBeLessThan(initialWidth);
    UI.crop(image, "n", naturalWidth, naturalHeight, [0, initialHeight / 2]);
    expect(image.height).toBeLessThan(initialHeight);
  });

  it("In the crop editor, dragging a handle crops the image, and dragging the image moves it within its crop (along one axis with shift)", () => {
    const image = API.createElement({
      type: "image",
      width: 200,
      height: 100,
      fileId: "file",
    });
    API.setElements([image]);
    // the file loaded, at twice the element's size
    const htmlImage = new Image();
    Object.defineProperties(htmlImage, {
      naturalWidth: { value: 400 },
      naturalHeight: { value: 200 },
    });
    h.app.imageCache.set(image.fileId!, {
      image: htmlImage,
      mimeType: "image/png",
    });
    API.setSelectedElements([image]);
    Keyboard.keyDown(KEYS.ENTER);
    expect(h.state.croppingElementId).toBe(image.id);

    UI.resize(image, "nw", [50, 25]);

    expect(API.getElement(image)).toMatchObject({ x: 50, y: 25, width: 150 });
    expect(API.getElement(image).crop).toMatchObject({ x: 100, y: 50 });

    // 20px to the right = 40px of the file, at twice the element's size
    mouse.downAt(100, 50);
    mouse.move(20, 0);
    mouse.upAt();

    expect(API.getElement(image)).toMatchObject({ x: 50, y: 25, width: 150 });
    expect(API.getElement(image).crop).toMatchObject({ x: 60, y: 50 });

    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.downAt(100, 50);
      mouse.move(10, 4);
      mouse.upAt();
    });

    expect(API.getElement(image).crop).toMatchObject({ x: 40, y: 50 });

    // dragged past the file's edge, it moves back as soon as dragged back
    mouse.downAt(100, 50);
    mouse.move(40, 0);
    expect(API.getElement(image).crop).toMatchObject({ x: 0 });
    mouse.move(-10, 0);
    mouse.upAt();

    expect(API.getElement(image).crop).toMatchObject({ x: 20, y: 50 });
  });

  it("In the crop editor, alt-dragging a handle crops the image from its center", () => {
    const image = API.createElement({
      type: "image",
      width: 200,
      height: 100,
      fileId: "file",
    });
    API.setElements([image]);
    // the file loaded, at twice the element's size
    const htmlImage = new Image();
    Object.defineProperties(htmlImage, {
      naturalWidth: { value: 400 },
      naturalHeight: { value: 200 },
    });
    h.app.imageCache.set(image.fileId!, {
      image: htmlImage,
      mimeType: "image/png",
    });
    API.setSelectedElements([image]);
    Keyboard.keyDown(KEYS.ENTER);

    // as resizing, pressing alt mid-drag crops about the center the drag
    // started with, and releasing it, from the opposite side again
    mouse.downAt(200, 50);
    mouse.moveTo(170, 50);
    expect(API.getElement(image)).toMatchObject({ x: 0, width: 170 });
    Keyboard.withModifierKeys({ alt: true }, () => {
      Keyboard.keyDown(KEYS.ALT);
    });
    expect(API.getElement(image)).toMatchObject({ x: 30, width: 140 });
    Keyboard.keyUp(KEYS.ALT);
    expect(API.getElement(image)).toMatchObject({ x: 0, width: 170 });
    mouse.moveTo(200, 50);
    mouse.upAt();

    UI.resize(image, "e", [-30, 0], { alt: true });

    expect(API.getElement(image)).toMatchObject({ x: 30, width: 140 });
    // 30px off each side = 60px of the file, at twice the element's size
    expect(API.getElement(image).crop).toMatchObject({ x: 60, width: 280 });

    // keeping the aspect ratio too
    UI.resize(image, "e", [-35, 0], { alt: true, shift: true });

    expect(API.getElement(image)).toMatchObject({
      x: 65,
      y: 25,
      width: 70,
      height: 50,
    });
  });

  it("In the crop editor, double-clicking a handle uncrops its side(s), mirrored with alt", () => {
    // the middle of an image twice the element's size, at (0, 0)
    const image = API.createElement({
      type: "image",
      x: 50,
      y: 25,
      width: 100,
      height: 50,
      fileId: "file",
    });
    API.setElements([image]);
    API.updateElement(image, {
      crop: {
        x: 100,
        y: 50,
        width: 200,
        height: 100,
        naturalWidth: 400,
        naturalHeight: 200,
      },
    });
    // bound near the image's south-east corner
    const arrow = UI.createElement("arrow", {
      x: 140,
      y: 300,
      width: 0,
      height: -230,
    });
    API.setSelectedElements([image]);
    Keyboard.keyDown(KEYS.ENTER);

    // the north-east handle
    mouse.doubleClickAt(150, 25);

    expect(API.getElement(image)).toMatchObject({
      x: 50,
      y: 0,
      width: 150,
      height: 75,
    });
    expect(API.getElement(image).crop).toMatchObject({ y: 0, width: 300 });
    // the arrow following the image
    const { x, points } = API.getElement(arrow);
    expect(x + points[1][0]).toBeCloseTo(185);

    Keyboard.undo();

    expect(API.getElement(image)).toMatchObject({ y: 25, width: 100 });

    // the west handle, and so the east one
    Keyboard.withModifierKeys({ alt: true }, () => {
      mouse.doubleClickAt(50, 50);
    });

    expect(API.getElement(image)).toMatchObject({
      x: 0,
      y: 25,
      width: 200,
      height: 50,
    });
    expect(API.getElement(image).crop).toMatchObject({ x: 0, width: 400 });
  });

  it("Cropping has minimal sizes", async () => {
    const image = h.elements[0] as ExcalidrawImageElement;
    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    UI.crop(image, "w", naturalWidth, naturalHeight, [initialWidth, 0]);
    expect(image.width).toBeLessThan(initialWidth);
    expect(image.width).toBeGreaterThan(0);
    UI.crop(image, "w", naturalWidth, naturalHeight, [-initialWidth, 0]);
    UI.crop(image, "n", naturalWidth, naturalHeight, [0, initialHeight]);
    expect(image.height).toBeLessThan(initialHeight);
    expect(image.height).toBeGreaterThan(0);
  });

  it("Preserve aspect ratio", async () => {
    let image = h.elements[0] as ExcalidrawImageElement;
    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    UI.crop(image, "w", naturalWidth, naturalHeight, [initialWidth / 3, 0]);

    let resizedWidth = image.width;
    let resizedHeight = image.height;

    // max height, cropping should not change anything
    UI.crop(
      image,
      "w",
      naturalWidth,
      naturalHeight,
      [-initialWidth / 3, 0],
      true,
    );
    expect(image.width).toBeCloseTo(resizedWidth, 10);
    expect(image.height).toBeCloseTo(resizedHeight, 10);

    // re-crop to initial state
    UI.crop(image, "w", naturalWidth, naturalHeight, [-initialWidth / 3, 0]);
    // change crop height and width
    UI.crop(image, "s", naturalWidth, naturalHeight, [0, -initialHeight / 2]);
    UI.crop(image, "e", naturalWidth, naturalHeight, [-initialWidth / 3, 0]);

    resizedWidth = image.width;
    resizedHeight = image.height;

    // test corner handle aspect ratio preserving
    UI.crop(image, "se", naturalWidth, naturalHeight, [initialWidth, 0], true);
    expect(image.width / image.height).toBe(resizedWidth / resizedHeight);
    expect(image.width).toBeLessThanOrEqual(initialWidth + 0.0001);
    expect(image.height).toBeLessThanOrEqual(initialHeight + 0.0001);

    // reset
    image = API.createElement({ type: "image", width: 200, height: 100 });
    API.setElements([image]);
    API.setAppState({
      selectedElementIds: {
        [image.id]: true,
      },
    });

    // 50 x 50 square
    UI.crop(image, "nw", naturalWidth, naturalHeight, [150, 50]);
    UI.crop(image, "n", naturalWidth, naturalHeight, [0, -100], true);
    expect(image.width).toBeCloseTo(image.height);
    // image is at the corner, not space to its right to expand, should not be able to resize
    expect(image.height).toBeCloseTo(50);

    UI.crop(image, "nw", naturalWidth, naturalHeight, [-150, -100], true);
    expect(image.width).toBeCloseTo(image.height);
    // max height should be reached
    expect(image.height).toBeCloseTo(initialHeight);
    expect(image.width).toBeCloseTo(initialHeight);
  });
});

describe("Cropping and other features", async () => {
  it("Cropping works independently of duplication", async () => {
    const image = h.elements[0] as ExcalidrawImageElement;
    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    UI.crop(image, "nw", naturalWidth, naturalHeight, [
      initialWidth / 2,
      initialHeight / 2,
    ]);
    Keyboard.keyDown(KEYS.ESCAPE);
    const duplicatedImage = duplicateElement(null, new Map(), image);
    act(() => {
      h.app.scene.insertElement(duplicatedImage);
    });

    expect(duplicatedImage.width).toBe(image.width);
    expect(duplicatedImage.height).toBe(image.height);

    UI.crop(duplicatedImage, "nw", naturalWidth, naturalHeight, [
      -initialWidth / 2,
      -initialHeight / 2,
    ]);
    expect(duplicatedImage.width).toBe(initialWidth);
    expect(duplicatedImage.height).toBe(initialHeight);
    const resizedWidth = image.width;
    const resizedHeight = image.height;

    expect(image.width).not.toBe(duplicatedImage.width);
    expect(image.height).not.toBe(duplicatedImage.height);
    UI.crop(duplicatedImage, "se", naturalWidth, naturalHeight, [
      -initialWidth / 1.5,
      -initialHeight / 1.5,
    ]);
    expect(duplicatedImage.width).not.toBe(initialWidth);
    expect(image.width).toBe(resizedWidth);
    expect(duplicatedImage.height).not.toBe(initialHeight);
    expect(image.height).toBe(resizedHeight);
  });

  it("Resizing should not affect crop", async () => {
    const image = h.elements[0] as ExcalidrawImageElement;
    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    UI.crop(image, "nw", naturalWidth, naturalHeight, [
      initialWidth / 2,
      initialHeight / 2,
    ]);
    const cropBeforeResizingCloned = cloneJSON(image.crop) as ImageCrop;
    expect(image.crop).not.toBe(null);

    UI.crop(image, "e", naturalWidth, naturalHeight, [200, 0]);
    compareCrops(cropBeforeResizingCloned, image.crop!);
    const cropBeforeResizing = image.crop;

    UI.resize(image, "s", [0, -100]);
    expect(cropBeforeResizing).toBe(image.crop);
    compareCrops(cropBeforeResizingCloned, image.crop!);

    UI.resize(image, "ne", [-50, -50]);
    expect(cropBeforeResizing).toBe(image.crop);
    compareCrops(cropBeforeResizingCloned, image.crop!);
  });

  it("Flipping does not change crop", async () => {
    const image = h.elements[0] as ExcalidrawImageElement;
    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).not.toBe(null);
    UI.crop(image, "nw", naturalWidth, naturalHeight, [
      initialWidth / 2,
      initialHeight / 2,
    ]);
    Keyboard.keyDown(KEYS.ESCAPE);
    const cropBeforeResizing = image.crop;
    const cropBeforeResizingCloned = cloneJSON(image.crop) as ImageCrop;

    API.executeAction(actionFlipHorizontal);
    expect(image.crop).toBe(cropBeforeResizing);
    compareCrops(cropBeforeResizingCloned, image.crop!);

    API.executeAction(actionFlipVertical);
    expect(image.crop).toBe(cropBeforeResizing);
    compareCrops(cropBeforeResizingCloned, image.crop!);
  });

  it("Exports should preserve crops", async () => {
    const image = h.elements[0] as NonDeleted<ExcalidrawImageElement>;
    const initialWidth = image.width;
    const initialHeight = image.height;

    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).not.toBe(null);
    UI.crop(image, "nw", naturalWidth, naturalHeight, [
      initialWidth / 2,
      initialHeight / 4,
    ]);
    Keyboard.keyDown(KEYS.ESCAPE);
    const widthToHeightRatio = image.width / image.height;

    const canvas = await exportScene({
      type: "canvas",
      data: {
        elements: [image],
        // @ts-ignore
        appState: h.state,
        files: h.app.files,
      },
      config: {
        padding: 0,
      },
    });
    const exportedCanvasRatio = canvas.width / canvas.height;

    expect(widthToHeightRatio).toBeCloseTo(exportedCanvasRatio);

    const svg = await exportScene({
      type: "svg",
      data: {
        elements: [image],
        // @ts-ignore
        appState: h.state,
        files: h.app.files,
      },
      config: {
        padding: 0,
      },
    });
    const svgWidth = svg.getAttribute("width");
    const svgHeight = svg.getAttribute("height");

    expect(svgWidth).toBeDefined();
    expect(svgHeight).toBeDefined();

    const exportedSvgRatio = Number(svgWidth) / Number(svgHeight);
    expect(widthToHeightRatio).toBeCloseTo(exportedSvgRatio);
  });

  it("blocks cropping, uncropping, and Enter text/frame editing on locked elements and in viewMode (#85b)", () => {
    const image = h.elements[0] as NonDeleted<ExcalidrawImageElement>;
    const { naturalWidth, naturalHeight } =
      generateRandomNaturalWidthAndHeight(image);

    // 1. actionToggleCropEditor must be disabled & blocked in viewMode
    API.setAppState({ viewModeEnabled: true });
    expect(h.app.actionManager.isActionEnabled(actionToggleCropEditor)).toBe(
      false,
    );
    expect(
      actionToggleCropEditor.predicate!(
        h.elements,
        h.state,
        h.app.props,
        h.app,
      ),
    ).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionToggleCropEditor);
    });
    expect(h.state.croppingElementId).toBeNull();
    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).toBeNull();

    // 2. Locked image cannot enter crop editor via action, Enter, or double-click, nor uncrop sides
    API.setAppState({ viewModeEnabled: false });
    act(() => {
      h.app.setActiveTool({ type: "selection" });
      h.app.selection.select(image);
    });
    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).toBe(image.id);
    UI.crop(image, "nw", naturalWidth, naturalHeight, [40, 20]);
    Keyboard.keyDown(KEYS.ESCAPE);
    expect(h.state.croppingElementId).toBeNull();

    const cropBeforeLock = cloneJSON(image.crop!);
    API.updateElement(image, { locked: true });
    API.setAppState({ selectedElementIds: { [image.id]: true } });

    expect(
      actionToggleCropEditor.predicate!(
        h.elements,
        h.state,
        h.app.props,
        h.app,
      ),
    ).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionToggleCropEditor);
    });
    expect(h.state.croppingElementId).toBeNull();
    Keyboard.keyDown(KEYS.ENTER);
    expect(h.state.croppingElementId).toBeNull();
    mouse.doubleClickOn(image);
    expect(h.state.croppingElementId).toBeNull();

    // Even if croppingElementId is forcibly set, maybeUncropSides & componentDidUpdate clear/block it
    API.setAppState({ croppingElementId: image.id });
    expect(h.state.croppingElementId).toBeNull();
    expect(h.scene.getNonDeletedElement(image.id)!.width).toBe(image.width);
    compareCrops(
      cropBeforeLock,
      (h.scene.getNonDeletedElement(image.id) as ExcalidrawImageElement).crop!,
    );

    // 3. Enter key must NOT open text editor or frame rename on locked elements or in viewMode
    const lockedRect = API.createElement({
      type: "rectangle",
      id: "s85b-locked-rect",
      x: 10,
      y: 10,
      width: 100,
      height: 60,
      locked: true,
    });
    const lockedFrame = API.createElement({
      type: "frame",
      id: "s85b-locked-frame",
      x: 150,
      y: 10,
      width: 120,
      height: 80,
      locked: true,
    });
    const unlockedFrame = API.createElement({
      type: "frame",
      id: "s85b-unlocked-frame",
      x: 300,
      y: 10,
      width: 120,
      height: 80,
    });
    API.setElements([lockedRect, lockedFrame, unlockedFrame]);

    API.setAppState({ selectedElementIds: { [lockedRect.id]: true } });
    Keyboard.keyPress(KEYS.ENTER);
    expect(h.state.editingTextElement).toBeNull();

    API.setAppState({ selectedElementIds: { [lockedFrame.id]: true } });
    Keyboard.keyPress(KEYS.ENTER);
    expect(h.state.editingFrame).toBeNull();

    API.setAppState({
      viewModeEnabled: true,
      selectedElementIds: { [unlockedFrame.id]: true },
    });
    Keyboard.keyPress(KEYS.ENTER);
    expect(h.state.editingFrame).toBeNull();
  });

  it("blocks frame-title dblclick rename on locked frame, clears editingFrame on lock, and blocks dblclick on locked text or locked boundText (red-team #85b)", () => {
    // Blocker 1: double-clicking frame title on a locked frame must NOT enter editingFrame
    const lockedFrame = API.createElement({
      type: "frame",
      id: "rt85b-locked-frame",
      x: 40,
      y: 40,
      width: 160,
      height: 120,
      locked: true,
    });
    const unlockedFrame = API.createElement({
      type: "frame",
      id: "rt85b-unlocked-frame",
      x: 240,
      y: 40,
      width: 160,
      height: 120,
    });
    API.setAppState({ width: 1000, height: 1000 });
    API.setElements([lockedFrame, unlockedFrame]);
    API.updateElement(lockedFrame, { name: "Locked Frame" });
    API.updateElement(unlockedFrame, { name: "Unlocked Frame" });

    const frameTitles =
      GlobalTestState.renderResult.container.querySelectorAll(".frame-name");
    const lockedTitle = Array.from(frameTitles).find((el) =>
      el.textContent?.includes("Locked Frame"),
    );
    expect(lockedTitle).toBeDefined();
    fireEvent.doubleClick(lockedTitle!);
    expect(h.state.editingFrame).toBeNull();

    // Locking an actively edited frame clears editingFrame via componentDidUpdate
    API.setAppState({ editingFrame: unlockedFrame.id });
    expect(h.state.editingFrame).toBe(unlockedFrame.id);
    API.updateElement(unlockedFrame, { locked: true });
    expect(h.state.editingFrame).toBeNull();

    // Blocker 2a: double-clicking a selected locked freestanding text does NOT open TextWysiwyg
    const lockedText = API.createElement({
      type: "text",
      id: "rt85b-locked-text",
      x: 50,
      y: 220,
      width: 80,
      height: 25,
      text: "Immutable",
      locked: true,
    });
    // Blocker 2b: unlocked container with a locked boundText does NOT open TextWysiwyg
    const unlockedBox = API.createElement({
      type: "rectangle",
      id: "rt85b-unlocked-box",
      x: 200,
      y: 220,
      width: 120,
      height: 80,
      boundElements: [{ type: "text", id: "rt85b-locked-bound-text" }],
    });
    const lockedBoundText = API.createElement({
      type: "text",
      id: "rt85b-locked-bound-text",
      x: 220,
      y: 245,
      width: 80,
      height: 25,
      text: "Locked Label",
      containerId: unlockedBox.id,
      locked: true,
    });
    API.setElements([lockedText, unlockedBox, lockedBoundText]);

    API.setAppState({ selectedElementIds: { [lockedText.id]: true } });
    mouse.doubleClickOn(lockedText);
    expect(h.state.editingTextElement).toBeNull();

    API.setAppState({ selectedElementIds: { [unlockedBox.id]: true } });
    mouse.doubleClickOn(unlockedBox);
    expect(h.state.editingTextElement).toBeNull();
  });

  describe("zero-dimension guards and flipped-crop adjustCropPosition parity (#97)", () => {
    const expectFiniteCropResult = (result: {
      x: number;
      y: number;
      width: number;
      height: number;
      crop: ImageCrop | null;
    }) => {
      expect(Number.isFinite(result.x)).toBe(true);
      expect(Number.isFinite(result.y)).toBe(true);
      expect(Number.isFinite(result.width)).toBe(true);
      expect(Number.isFinite(result.height)).toBe(true);
      if (result.crop) {
        expect(Number.isFinite(result.crop.x)).toBe(true);
        expect(Number.isFinite(result.crop.y)).toBe(true);
        expect(Number.isFinite(result.crop.width)).toBe(true);
        expect(Number.isFinite(result.crop.height)).toBe(true);
        expect(Number.isFinite(result.crop.naturalWidth)).toBe(true);
        expect(Number.isFinite(result.crop.naturalHeight)).toBe(true);
      }
    };

    it("cropElement never emits NaN or Infinity on zero/negative/non-finite dimensions or natural sizes", () => {
      const degenerateImages = [
        API.createElement({
          type: "image",
          id: "zero-w",
          x: 20,
          y: 30,
          width: 0,
          height: 100,
        }),
        API.createElement({
          type: "image",
          id: "zero-h",
          x: 20,
          y: 30,
          width: 100,
          height: 0,
        }),
        API.createElement({
          type: "image",
          id: "zero-both",
          x: 20,
          y: 30,
          width: 0,
          height: 0,
        }),
        API.createElement({
          type: "image",
          id: "neg-w",
          x: 20,
          y: 30,
          width: -10,
          height: 100,
        }),
      ];

      for (const img of degenerateImages) {
        const elementsMap = arrayToMap([img]);
        for (const shouldMaintainAspectRatio of [false, true]) {
          for (const handle of ["se", "e", "n", "nw"] as const) {
            const res = cropElement(
              img,
              elementsMap,
              handle,
              400,
              200,
              60,
              70,
              { shouldMaintainAspectRatio },
            );
            expectFiniteCropResult(res);
            expect(res).toEqual({
              x: img.x,
              y: img.y,
              width: img.width,
              height: img.height,
              crop: img.crop,
            });
          }
        }
      }

      const validImg = API.createElement({
        type: "image",
        id: "valid-img-bad-nat",
        x: 10,
        y: 20,
        width: 100,
        height: 80,
      });
      const validMap = arrayToMap([validImg]);
      for (const [natW, natH, px, py] of [
        [0, 200, 50, 50],
        [400, 0, 50, 50],
        [Number.NaN, 200, 50, 50],
        [400, Number.POSITIVE_INFINITY, 50, 50],
        [400, 200, Number.NaN, 50],
        [400, 200, 50, Number.POSITIVE_INFINITY],
      ] as const) {
        for (const shouldMaintainAspectRatio of [false, true]) {
          const res = cropElement(
            validImg,
            validMap,
            "se",
            natW,
            natH,
            px,
            py,
            { shouldMaintainAspectRatio },
          );
          expectFiniteCropResult(res);
          expect(res).toEqual({
            x: validImg.x,
            y: validImg.y,
            width: validImg.width,
            height: validImg.height,
            crop: validImg.crop,
          });
        }
      }
    });

    it("uncropElementSides and getUncroppedImageElement stay finite on zero-dimension cropped images (including rotated)", () => {
      const baseCrop: ImageCrop = {
        x: 40,
        y: 50,
        width: 100,
        height: 100,
        naturalWidth: 200,
        naturalHeight: 200,
      };

      const zeroDimCropped = [
        {
          ...API.createElement({
            type: "image",
            id: "uncrop-zero-w",
            x: 50,
            y: 40,
            width: 0,
            height: 100,
            angle: (Math.PI / 4) as Radians,
          }),
          crop: baseCrop,
        },
        {
          ...API.createElement({
            type: "image",
            id: "uncrop-zero-h",
            x: 50,
            y: 40,
            width: 100,
            height: 0,
            angle: (Math.PI / 4) as Radians,
          }),
          crop: baseCrop,
        },
        {
          ...API.createElement({
            type: "image",
            id: "uncrop-zero-both",
            x: 50,
            y: 40,
            width: 0,
            height: 0,
            angle: (Math.PI / 6) as Radians,
          }),
          crop: baseCrop,
        },
      ];

      for (const img of zeroDimCropped) {
        const map = arrayToMap([img]);
        expect(uncropElementSides(img, map, "se", false)).toBeNull();
        expect(uncropElementSides(img, map, "nw", true)).toBeNull();

        const uncropped = getUncroppedImageElement(img, map);
        expect(uncropped.crop).toBeNull();
        expect(Number.isFinite(uncropped.x)).toBe(true);
        expect(Number.isFinite(uncropped.y)).toBe(true);
        expect(Number.isFinite(uncropped.width)).toBe(true);
        expect(Number.isFinite(uncropped.height)).toBe(true);
      }

      // Non-finite natural crop returns finite values for getFlipAdjustedCropPosition(..., true)
      const nanCropImg: ExcalidrawImageElement = {
        ...API.createElement({
          type: "image",
          id: "nan-crop-img",
          x: 10,
          y: 20,
          width: 100,
          height: 80,
          scale: [-1, -1],
        }),
        crop: {
          x: Number.NaN,
          y: Number.POSITIVE_INFINITY,
          width: 50,
          height: 50,
          naturalWidth: 200,
          naturalHeight: 200,
        },
      };
      const natPos = getFlipAdjustedCropPosition(nanCropImg, true);
      expect(natPos).not.toBeNull();
      expect(Number.isFinite(natPos!.x)).toBe(true);
      expect(Number.isFinite(natPos!.y)).toBe(true);
      const dispPos = getFlipAdjustedCropPosition(nanCropImg, false);
      expect(dispPos).not.toBeNull();
      expect(Number.isFinite(dispPos!.x)).toBe(true);
      expect(Number.isFinite(dispPos!.y)).toBe(true);

      // Degenerate crop dimensions (zero/negative/NaN crop.width, crop.height, naturalWidth, naturalHeight)
      const degenerateCrops: readonly ImageCrop[] = [
        {
          x: 10,
          y: 10,
          width: 0,
          height: 50,
          naturalWidth: 200,
          naturalHeight: 200,
        },
        {
          x: 10,
          y: 10,
          width: 50,
          height: -10,
          naturalWidth: 200,
          naturalHeight: 200,
        },
        {
          x: 10,
          y: 10,
          width: 50,
          height: 50,
          naturalWidth: 0,
          naturalHeight: 200,
        },
        {
          x: 10,
          y: 10,
          width: 50,
          height: 50,
          naturalWidth: 200,
          naturalHeight: Number.NaN,
        },
      ];
      for (const badCrop of degenerateCrops) {
        const img: ExcalidrawImageElement = {
          ...API.createElement({
            type: "image",
            x: 20,
            y: 30,
            width: 100,
            height: 80,
          }),
          crop: badCrop,
        };
        const map = arrayToMap([img]);
        expect(uncropElementSides(img, map, "se", false)).toBeNull();
        for (const shouldMaintainAspectRatio of [false, true]) {
          const cropped = cropElement(img, map, "se", 200, 200, 70, 70, {
            shouldMaintainAspectRatio,
          });
          expect(Number.isFinite(cropped.x)).toBe(true);
          expect(Number.isFinite(cropped.y)).toBe(true);
          expect(Number.isFinite(cropped.width)).toBe(true);
          expect(Number.isFinite(cropped.height)).toBe(true);
          expect(cropped.crop).toBe(badCrop);
        }
        const dims = getUncroppedWidthAndHeight(img);
        expect(Number.isFinite(dims.width)).toBe(true);
        expect(Number.isFinite(dims.height)).toBe(true);
        const pos = getFlipAdjustedCropPosition(img, false);
        expect(pos).not.toBeNull();
        expect(Number.isFinite(pos!.x)).toBe(true);
        expect(Number.isFinite(pos!.y)).toBe(true);
        const uncropped = getUncroppedImageElement(img, map);
        expect(Number.isFinite(uncropped.x)).toBe(true);
        expect(Number.isFinite(uncropped.y)).toBe(true);
        expect(Number.isFinite(uncropped.width)).toBe(true);
        expect(Number.isFinite(uncropped.height)).toBe(true);
      }

      // Out-of-bounds crop.x / crop.y must never synthesize zero or negative dimensions
      const oobCases: readonly {
        scale: [1 | -1, 1 | -1];
        handle: "e" | "s" | "se";
        crop: ImageCrop;
      }[] = [
        {
          scale: [1, 1],
          handle: "e",
          crop: {
            x: 200,
            y: 0,
            width: 100,
            height: 100,
            naturalWidth: 200,
            naturalHeight: 200,
          },
        },
        {
          scale: [1, 1],
          handle: "e",
          crop: {
            x: 250,
            y: 0,
            width: 100,
            height: 100,
            naturalWidth: 200,
            naturalHeight: 200,
          },
        },
        {
          scale: [-1, 1],
          handle: "e",
          crop: {
            x: -250,
            y: 0,
            width: 100,
            height: 100,
            naturalWidth: 200,
            naturalHeight: 200,
          },
        },
        {
          scale: [1, 1],
          handle: "s",
          crop: {
            x: 0,
            y: 250,
            width: 100,
            height: 100,
            naturalWidth: 200,
            naturalHeight: 200,
          },
        },
        {
          scale: [1, -1],
          handle: "s",
          crop: {
            x: 0,
            y: -250,
            width: 100,
            height: 100,
            naturalWidth: 200,
            naturalHeight: 200,
          },
        },
      ];
      for (const { scale, handle, crop } of oobCases) {
        const img: ExcalidrawImageElement = {
          ...API.createElement({
            type: "image",
            x: 40,
            y: 40,
            width: 100,
            height: 100,
            scale: [...scale],
          }),
          crop,
        };
        const map = arrayToMap([img]);
        expect(uncropElementSides(img, map, handle, false)).toBeNull();
        expect(uncropElementSides(img, map, "se", false)).toBeNull();

        for (const shouldMaintainAspectRatio of [false, true]) {
          const cropped = cropElement(img, map, "se", 200, 200, 90, 90, {
            shouldMaintainAspectRatio,
          });
          expectFiniteCropResult(cropped);
          expect(cropped.width).toBeGreaterThan(0);
          expect(cropped.height).toBeGreaterThan(0);
          if (cropped.crop) {
            expect(cropped.crop.width).toBeGreaterThan(0);
            expect(cropped.crop.height).toBeGreaterThan(0);
          }
        }
      }

      // Extreme scale underflow (width * scaleX -> 0) rejects cleanly without synthesizing crop.width === 0
      const underflowImg: ExcalidrawImageElement = {
        ...API.createElement({
          type: "image",
          x: 0,
          y: 0,
          width: 1e160,
          height: 100,
        }),
        crop: {
          x: 0,
          y: 0,
          width: 1e-150,
          height: 100,
          naturalWidth: 2e-150,
          naturalHeight: 200,
        },
      };
      const underflowMap = arrayToMap([underflowImg]);
      const underflowCropped = cropElement(
        underflowImg,
        underflowMap,
        "se",
        2e-150,
        200,
        1e-20,
        50,
      );
      expectFiniteCropResult(underflowCropped);
      expect(underflowCropped.width).toBeGreaterThan(0);
      expect(underflowCropped.height).toBeGreaterThan(0);
      if (underflowCropped.crop) {
        expect(underflowCropped.crop.width).toBeGreaterThan(0);
        expect(underflowCropped.crop.height).toBeGreaterThan(0);
      }

      // Non-finite element x/y/width/height fallback in getUncroppedImageElement
      const nonFinitePosImg: ExcalidrawImageElement = {
        ...API.createElement({
          type: "image",
          x: Number.NaN,
          y: Number.POSITIVE_INFINITY,
          width: 100,
          height: 80,
        }),
        crop: baseCrop,
      };
      const uncroppedNonFinite = getUncroppedImageElement(
        nonFinitePosImg,
        arrayToMap([nonFinitePosImg]),
      );
      expect(Number.isFinite(uncroppedNonFinite.x)).toBe(true);
      expect(Number.isFinite(uncroppedNonFinite.y)).toBe(true);
      expect(Number.isFinite(uncroppedNonFinite.width)).toBe(true);
      expect(Number.isFinite(uncroppedNonFinite.height)).toBe(true);
    });

    it("getUncroppedImageElement matches getFlipAdjustedCropPosition on flipped cropped images with signed negative offsets and positive controls", () => {
      const scales: readonly [1 | -1, 1 | -1][] = [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ];
      const angles: readonly Radians[] = [
        0 as Radians,
        (Math.PI / 6) as Radians,
      ];
      const cropCases: readonly ImageCrop[] = [
        // Signed negative offsets (e.g. out-of-bounds or -1e-9 float drift)
        {
          x: -20,
          y: -15,
          width: 200,
          height: 100,
          naturalWidth: 400,
          naturalHeight: 200,
        },
        {
          x: -1e-9,
          y: -1e-9,
          width: 200,
          height: 100,
          naturalWidth: 400,
          naturalHeight: 200,
        },
        // Positive control: standard positive interior crop
        {
          x: 60,
          y: 30,
          width: 200,
          height: 100,
          naturalWidth: 400,
          naturalHeight: 200,
        },
      ];

      for (const scale of scales) {
        for (const angle of angles) {
          for (const crop of cropCases) {
            const img: ExcalidrawImageElement = {
              ...API.createElement({
                type: "image",
                x: 120,
                y: 80,
                width: 100,
                height: 50,
                scale: [...scale],
                angle,
              }),
              crop,
            };
            const map = arrayToMap([img]);
            const flipAdjusted = getFlipAdjustedCropPosition(img)!;
            const uncropped = getUncroppedImageElement(img, map);

            expect(uncropped.width).toBeCloseTo(200, 8);
            expect(uncropped.height).toBeCloseTo(100, 8);

            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const imgCenter = pointFrom(
              img.x + img.width / 2,
              img.y + img.height / 2,
            );
            const imgRotatedTopLeft = pointRotateRads(
              pointFrom(img.x, img.y),
              imgCenter,
              angle,
            );
            const expectedRotatedTopLeft = [
              imgRotatedTopLeft[0] -
                flipAdjusted.x * cos -
                flipAdjusted.y * -sin,
              imgRotatedTopLeft[1] -
                flipAdjusted.x * sin -
                flipAdjusted.y * cos,
            ];

            const uncroppedCenter = pointFrom(
              uncropped.x + uncropped.width / 2,
              uncropped.y + uncropped.height / 2,
            );
            const actualRotatedTopLeft = pointRotateRads(
              pointFrom(uncropped.x, uncropped.y),
              uncroppedCenter,
              angle,
            );

            expect(actualRotatedTopLeft[0]).toBeCloseTo(
              expectedRotatedTopLeft[0],
              8,
            );
            expect(actualRotatedTopLeft[1]).toBeCloseTo(
              expectedRotatedTopLeft[1],
              8,
            );
          }
        }
      }
    });
  });
});
