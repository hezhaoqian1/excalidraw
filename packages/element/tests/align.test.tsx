import { vi } from "vitest";

import { KEYS } from "@excalidraw/common";
import {
  CaptureUpdateAction,
  LinearElementEditor,
  alignElements,
  bindBindingElement,
  getCommonBoundingBox,
  getTextElementWithAccuratePosition,
  updateBoundArrow,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import {
  actionAlignVerticallyCentered,
  actionAlignHorizontallyCentered,
  actionGroup,
  actionAlignTop,
  actionAlignBottom,
  actionAlignLeft,
  actionAlignRight,
} from "@excalidraw/excalidraw/actions";
import { defaultLang, setLanguage } from "@excalidraw/excalidraw/i18n";
import { Excalidraw } from "@excalidraw/excalidraw";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { UI, Pointer, Keyboard } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  GlobalTestState,
  act,
  unmountComponent,
  render,
} from "@excalidraw/excalidraw/tests/test-utils";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawTextElement,
  NonDeleted,
} from "@excalidraw/element/types";

const mouse = new Pointer("mouse");

const createAndSelectTwoRectangles = () => {
  UI.clickTool("rectangle");
  mouse.down();
  mouse.up(100, 100);

  UI.clickTool("rectangle");
  mouse.down(10, 10);
  mouse.up(100, 100);

  // Select the first element.
  // The second rectangle is already reselected because it was the last element created
  mouse.reset();
  Keyboard.withModifierKeys({ shift: true }, () => {
    mouse.moveTo(10, 0);
    mouse.click();
  });
};

const createAndSelectTwoRectanglesWithDifferentSizes = () => {
  UI.clickTool("rectangle");
  mouse.down();
  mouse.up(100, 100);

  UI.clickTool("rectangle");
  mouse.down(10, 10);
  mouse.up(110, 110);

  // Select the first element.
  // The second rectangle is already reselected because it was the last element created
  mouse.reset();
  Keyboard.withModifierKeys({ shift: true }, () => {
    mouse.moveTo(10, 0);
    mouse.click();
  });
};

describe("aligning", () => {
  beforeEach(async () => {
    unmountComponent();
    mouse.reset();

    await act(() => {
      return setLanguage(defaultLang);
    });
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  it("aligns two objects correctly to the top", () => {
    createAndSelectTwoRectangles();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);

    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyPress(KEYS.ARROW_UP);
    });

    // Check if x position did not change
    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(0);
  });

  it("aligns two objects correctly to the bottom", () => {
    createAndSelectTwoRectangles();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);

    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyPress(KEYS.ARROW_DOWN);
    });

    // Check if x position did not change
    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(110);
    expect(API.getSelectedElements()[1].y).toEqual(110);
  });

  it("aligns two objects correctly to the left", () => {
    createAndSelectTwoRectangles();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);

    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyPress(KEYS.ARROW_LEFT);
    });

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(0);

    // Check if y position did not change
    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);
  });

  it("aligns two objects correctly to the right", () => {
    createAndSelectTwoRectangles();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);

    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyPress(KEYS.ARROW_RIGHT);
    });

    expect(API.getSelectedElements()[0].x).toEqual(110);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    // Check if y position did not change
    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);
  });

  it("centers two objects with different sizes correctly vertically", () => {
    createAndSelectTwoRectanglesWithDifferentSizes();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);

    API.executeAction(actionAlignVerticallyCentered);

    // Check if x position did not change
    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(60);
    expect(API.getSelectedElements()[1].y).toEqual(55);
  });

  it("centers two objects with different sizes correctly horizontally", () => {
    createAndSelectTwoRectanglesWithDifferentSizes();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(110);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(60);
    expect(API.getSelectedElements()[1].x).toEqual(55);

    // Check if y position did not change
    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(110);
  });

  const createAndSelectGroupAndRectangle = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // Select the first element.
    // The second rectangle is already reselected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);

    mouse.reset();
    UI.clickTool("rectangle");
    mouse.down(200, 200);
    mouse.up(100, 100);

    // Add the created group to the current selection
    mouse.restorePosition(0, 0);
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });
  };

  it("aligns a group with another element correctly to the top", () => {
    createAndSelectGroupAndRectangle();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(0);
  });

  it("aligns a group with another element correctly to the bottom", () => {
    createAndSelectGroupAndRectangle();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(200);
    expect(API.getSelectedElements()[2].y).toEqual(200);
  });

  it("aligns a group with another element correctly to the left", () => {
    createAndSelectGroupAndRectangle();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(0);
  });

  it("aligns a group with another element correctly to the right", () => {
    createAndSelectGroupAndRectangle();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(200);
    expect(API.getSelectedElements()[2].x).toEqual(200);
  });

  it("centers a group with another element correctly vertically", () => {
    createAndSelectGroupAndRectangle();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(50);
    expect(API.getSelectedElements()[1].y).toEqual(150);
    expect(API.getSelectedElements()[2].y).toEqual(100);
  });

  it("centers a group with another element correctly horizontally", () => {
    createAndSelectGroupAndRectangle();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(50);
    expect(API.getSelectedElements()[1].x).toEqual(150);
    expect(API.getSelectedElements()[2].x).toEqual(100);
  });

  const createAndSelectTwoGroups = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // Select the first element.
    // The second rectangle is already selected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);

    mouse.reset();
    UI.clickTool("rectangle");
    mouse.down(200, 200);
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    mouse.restorePosition(210, 200);
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.click();
    });

    API.executeAction(actionGroup);

    // Select the first group.
    // The second group is already selected because it was the last group created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });
  };

  it("aligns two groups correctly to the top", () => {
    createAndSelectTwoGroups();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(0);
    expect(API.getSelectedElements()[3].y).toEqual(100);
  });

  it("aligns two groups correctly to the bottom", () => {
    createAndSelectTwoGroups();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(200);
    expect(API.getSelectedElements()[1].y).toEqual(300);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);
  });

  it("aligns two groups correctly to the left", () => {
    createAndSelectTwoGroups();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(0);
    expect(API.getSelectedElements()[3].x).toEqual(100);
  });

  it("aligns two groups correctly to the right", () => {
    createAndSelectTwoGroups();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(200);
    expect(API.getSelectedElements()[1].x).toEqual(300);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);
  });

  it("centers two groups correctly vertically", () => {
    createAndSelectTwoGroups();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(200);
    expect(API.getSelectedElements()[2].y).toEqual(100);
    expect(API.getSelectedElements()[3].y).toEqual(200);
  });

  it("centers two groups correctly horizontally", () => {
    createAndSelectTwoGroups();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(200);
    expect(API.getSelectedElements()[2].x).toEqual(100);
    expect(API.getSelectedElements()[3].x).toEqual(200);
  });

  const createAndSelectNestedGroupAndRectangle = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // Select the first element.
    // The second rectangle is already reselected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    // Create first group of rectangles
    API.executeAction(actionGroup);

    mouse.reset();
    UI.clickTool("rectangle");
    mouse.down(200, 200);
    mouse.up(100, 100);

    // Add group to current selection
    mouse.restorePosition(10, 0);
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.click();
    });

    // Create the nested group
    API.executeAction(actionGroup);

    mouse.reset();
    UI.clickTool("rectangle");
    mouse.down(300, 300);
    mouse.up(100, 100);

    // Select the nested group, the rectangle is already selected
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });
  };

  it("aligns nested group and other element correctly to the top", () => {
    createAndSelectNestedGroupAndRectangle();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(0);
  });

  it("aligns nested group and other element correctly to the bottom", () => {
    createAndSelectNestedGroupAndRectangle();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(200);
    expect(API.getSelectedElements()[2].y).toEqual(300);
    expect(API.getSelectedElements()[3].y).toEqual(300);
  });

  it("aligns nested group and other element correctly to the left", () => {
    createAndSelectNestedGroupAndRectangle();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(0);
  });

  it("aligns nested group and other element correctly to the right", () => {
    createAndSelectNestedGroupAndRectangle();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(200);
    expect(API.getSelectedElements()[2].x).toEqual(300);
    expect(API.getSelectedElements()[3].x).toEqual(300);
  });

  it("centers nested group and other element correctly vertically", () => {
    createAndSelectNestedGroupAndRectangle();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);
    expect(API.getSelectedElements()[3].y).toEqual(300);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(50);
    expect(API.getSelectedElements()[1].y).toEqual(150);
    expect(API.getSelectedElements()[2].y).toEqual(250);
    expect(API.getSelectedElements()[3].y).toEqual(150);
  });

  it("centers nested group and other element correctly horizontally", () => {
    createAndSelectNestedGroupAndRectangle();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);
    expect(API.getSelectedElements()[3].x).toEqual(300);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(50);
    expect(API.getSelectedElements()[1].x).toEqual(150);
    expect(API.getSelectedElements()[2].x).toEqual(250);
    expect(API.getSelectedElements()[3].x).toEqual(150);
  });

  const createGroupAndSelectInEditGroupMode = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // select the first element.
    // The second rectangle is already reselected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);
    mouse.reset();
    mouse.moveTo(10, 0);
    mouse.doubleClick();

    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.click();
      mouse.moveTo(100, 100);
      mouse.click();
    });
  };

  it("aligns elements within a group while in group edit mode correctly to the top", () => {
    createGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(0);
  });
  it("aligns elements within a group while in group edit mode correctly to the bottom", () => {
    createGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(100);
  });
  it("aligns elements within a group while in group edit mode correctly to the left", () => {
    createGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(0);
  });
  it("aligns elements within a group while in group edit mode correctly to the right", () => {
    createGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(100);
  });
  it("aligns elements within a group while in group edit mode correctly to the vertical center", () => {
    createGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(50);
    expect(API.getSelectedElements()[1].y).toEqual(50);
  });
  it("aligns elements within a group while in group edit mode correctly to the horizontal center", () => {
    createGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(50);
    expect(API.getSelectedElements()[1].x).toEqual(50);
  });

  const createNestedGroupAndSelectInEditGroupMode = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // Select the first element.
    // The second rectangle is already reselected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);

    mouse.reset();
    mouse.moveTo(200, 200);
    // create third element
    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // third element is already selected, select the initial group and group together
    mouse.reset();

    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);

    // double click to enter edit mode
    mouse.doubleClick();

    // select nested group and other element within the group
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(200, 200);
      mouse.click();
    });
  };

  it("aligns element and nested group while in group edit mode correctly to the top", () => {
    createNestedGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(0);
  });
  it("aligns element and nested group while in group edit mode correctly to the bottom", () => {
    createNestedGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(200);
    expect(API.getSelectedElements()[2].y).toEqual(200);
  });
  it("aligns element and nested group while in group edit mode correctly to the left", () => {
    createNestedGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(0);
  });
  it("aligns element and nested group while in group edit mode correctly to the right", () => {
    createNestedGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(200);
    expect(API.getSelectedElements()[2].x).toEqual(200);
  });
  it("aligns element and nested group while in group edit mode correctly to the vertical center", () => {
    createNestedGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(50);
    expect(API.getSelectedElements()[1].y).toEqual(150);
    expect(API.getSelectedElements()[2].y).toEqual(100);
  });
  it("aligns elements and nested group within a group while in group edit mode correctly to the horizontal center", () => {
    createNestedGroupAndSelectInEditGroupMode();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(50);
    expect(API.getSelectedElements()[1].x).toEqual(150);
    expect(API.getSelectedElements()[2].x).toEqual(100);
  });

  const createAndSelectSingleGroup = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // Select the first element.
    // The second rectangle is already reselected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);
  };

  it("aligns elements within a single-selected group correctly to the top", () => {
    createAndSelectSingleGroup();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(0);
  });
  it("aligns elements within a single-selected group correctly to the bottom", () => {
    createAndSelectSingleGroup();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(100);
  });
  it("aligns elements within a single-selected group correctly to the left", () => {
    createAndSelectSingleGroup();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(0);
  });
  it("aligns elements within a single-selected group correctly to the right", () => {
    createAndSelectSingleGroup();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(100);
  });
  it("aligns elements within a single-selected group correctly to the vertical center", () => {
    createAndSelectSingleGroup();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(50);
    expect(API.getSelectedElements()[1].y).toEqual(50);
  });
  it("aligns elements within a single-selected group correctly to the horizontal center", () => {
    createAndSelectSingleGroup();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(50);
    expect(API.getSelectedElements()[1].x).toEqual(50);
  });

  const createAndSelectSingleGroupWithNestedGroup = () => {
    UI.clickTool("rectangle");
    mouse.down();
    mouse.up(100, 100);

    UI.clickTool("rectangle");
    mouse.down(0, 0);
    mouse.up(100, 100);

    // Select the first element.
    // The second rectangle is already reselected because it was the last element created
    mouse.reset();
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.moveTo(10, 0);
      mouse.click();
    });

    API.executeAction(actionGroup);

    mouse.reset();
    UI.clickTool("rectangle");
    mouse.down(200, 200);
    mouse.up(100, 100);

    // Add group to current selection
    mouse.restorePosition(10, 0);
    Keyboard.withModifierKeys({ shift: true }, () => {
      mouse.click();
    });

    // Create the nested group
    API.executeAction(actionGroup);
  };
  it("aligns elements within a single-selected group containing a nested group correctly to the top", () => {
    createAndSelectSingleGroupWithNestedGroup();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignTop);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(0);
  });
  it("aligns elements within a single-selected group containing a nested group correctly to the bottom", () => {
    createAndSelectSingleGroupWithNestedGroup();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignBottom);

    expect(API.getSelectedElements()[0].y).toEqual(100);
    expect(API.getSelectedElements()[1].y).toEqual(200);
    expect(API.getSelectedElements()[2].y).toEqual(200);
  });
  it("aligns elements within a single-selected group containing a nested group correctly to the left", () => {
    createAndSelectSingleGroupWithNestedGroup();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignLeft);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(0);
  });
  it("aligns elements within a single-selected group containing a nested group correctly to the right", () => {
    createAndSelectSingleGroupWithNestedGroup();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignRight);

    expect(API.getSelectedElements()[0].x).toEqual(100);
    expect(API.getSelectedElements()[1].x).toEqual(200);
    expect(API.getSelectedElements()[2].x).toEqual(200);
  });
  it("aligns elements within a single-selected group containing a nested group correctly to the vertical center", () => {
    createAndSelectSingleGroupWithNestedGroup();

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(100);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(actionAlignVerticallyCentered);

    expect(API.getSelectedElements()[0].y).toEqual(50);
    expect(API.getSelectedElements()[1].y).toEqual(150);
    expect(API.getSelectedElements()[2].y).toEqual(100);
  });
  it("aligns elements within a single-selected group containing a nested group correctly to the horizontal center", () => {
    createAndSelectSingleGroupWithNestedGroup();

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(100);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(actionAlignHorizontallyCentered);

    expect(API.getSelectedElements()[0].x).toEqual(50);
    expect(API.getSelectedElements()[1].x).toEqual(150);
    expect(API.getSelectedElements()[2].x).toEqual(100);
  });

  const createAndSelectGroupWithBoundTextAndRectangle = () => {
    const groupId = "group-with-bound-text";

    // container is vertically/horizontally centered around its bound text
    const container = API.createElement({
      type: "rectangle",
      id: "container",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      groupIds: [groupId],
      boundElements: [{ type: "text", id: "bound-text" }],
    });

    const boundText = API.createElement({
      type: "text",
      id: "bound-text",
      x: 120,
      y: 140,
      width: 60,
      height: 20,
      containerId: container.id,
      groupIds: [groupId],
    });

    const groupedRectangle = API.createElement({
      type: "rectangle",
      id: "grouped-rectangle",
      x: 100,
      y: 200,
      width: 100,
      height: 100,
      groupIds: [groupId],
    });

    const standaloneRectangle = API.createElement({
      type: "rectangle",
      id: "standalone-rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });

    API.setElements([
      container,
      boundText,
      groupedRectangle,
      standaloneRectangle,
    ]);

    API.setSelectedElements([container, groupedRectangle, standaloneRectangle]);

    return { container, boundText, groupedRectangle, standaloneRectangle };
  };

  it("keeps a bound text within its container when aligning a group to the top", () => {
    const { container, boundText, groupedRectangle, standaloneRectangle } =
      createAndSelectGroupWithBoundTextAndRectangle();

    API.executeAction(actionAlignTop);

    expect(API.getElement(standaloneRectangle).y).toEqual(0);
    expect(API.getElement(container).y).toEqual(0);
    expect(API.getElement(groupedRectangle).y).toEqual(100);

    expect(API.getElement(boundText).y).toEqual(40);
    expect(API.getElement(boundText).x).toEqual(120);
  });

  it("keeps a bound text within its container when aligning a group to the left", () => {
    const { container, boundText, groupedRectangle, standaloneRectangle } =
      createAndSelectGroupWithBoundTextAndRectangle();

    API.executeAction(actionAlignLeft);

    expect(API.getElement(standaloneRectangle).x).toEqual(0);
    expect(API.getElement(container).x).toEqual(0);
    expect(API.getElement(groupedRectangle).x).toEqual(0);

    expect(API.getElement(boundText).x).toEqual(20);
    expect(API.getElement(boundText).y).toEqual(140);
  });

  describe("bound arrows during alignElements", () => {
    const getH = () =>
      GlobalTestState.interactiveCanvas.ownerDocument.defaultView!.h;

    const getArrowEndpointsGlobal = (
      arrow: NonDeleted<ExcalidrawArrowElement>,
    ) => {
      const elementsMap = getH().scene.getNonDeletedElementsMap();
      return {
        start: LinearElementEditor.getPointAtIndexGlobalCoordinates(
          arrow,
          0,
          elementsMap,
        ),
        end: LinearElementEditor.getPointAtIndexGlobalCoordinates(
          arrow,
          -1,
          elementsMap,
        ),
      };
    };

    const expectPointNearRect = (
      pt: readonly [number, number],
      rect: { x: number; y: number; width: number; height: number },
      maxGap = 25,
    ) => {
      const dx = Math.max(rect.x - pt[0], 0, pt[0] - (rect.x + rect.width));
      const dy = Math.max(rect.y - pt[1], 0, pt[1] - (rect.y + rect.height));
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(maxGap);
    };

    it("keeps a selected ungrouped bound arrow and its bound label attached to both targets on alignTop without launching them into mid-air", () => {
      const r1 = API.createElement({
        type: "rectangle",
        id: "align-r1",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "align-r2",
        x: 260,
        y: 180,
        width: 100,
        height: 80,
      });
      const arrowLabel = API.createElement({
        type: "text",
        id: "align-arrow-label",
        x: 150,
        y: -80,
        width: 60,
        height: 24,
        text: "flow",
        containerId: "align-arrow",
      });
      const arrow = API.createElement({
        type: "arrow",
        id: "align-arrow",
        x: 100,
        y: 40,
        width: 160,
        height: 180,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(160, 180)],
        boundElements: [{ id: arrowLabel.id, type: "text" }],
      }) as NonDeleted<ExcalidrawArrowElement>;

      API.setElements([r1, r2, arrow, arrowLabel]);
      const h = getH();
      const scene = h.scene;
      act(() => {
        bindBindingElement(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElement(
            r1.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          scene,
          h.state.zoom,
        );
        bindBindingElement(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElement(
            r2.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "end",
          scene,
          h.state.zoom,
        );
        updateBoundArrow(
          scene.getNonDeletedElement(
            arrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene,
          scene.getNonDeletedElementsMap(),
        );
      });

      API.setSelectedElements([
        scene.getNonDeletedElement(r1.id)!,
        scene.getNonDeletedElement(r2.id)!,
        scene.getNonDeletedElement(arrow.id)!,
        scene.getNonDeletedElement(arrowLabel.id)!,
      ]);

      const triggerSpy = vi.spyOn(scene, "triggerUpdate");
      act(() => {
        alignElements(
          scene.getSelectedElements(h.state),
          { position: "start", axis: "y" },
          scene,
          h.state,
        );
      });
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      triggerSpy.mockRestore();

      const r1After = scene.getNonDeletedElement(r1.id)!;
      const r2After = scene.getNonDeletedElement(r2.id)!;
      const arrowAfter = scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const labelAfter = scene.getNonDeletedElement(
        arrowLabel.id,
      ) as NonDeleted<ExcalidrawTextElement>;

      // Neither the dependent arrow nor its above-top label (y=-80) distorted alignTop target (y=0)
      expect(r1After.y).toBe(0);
      expect(r2After.y).toBe(0);
      expect(arrowAfter.startBinding?.elementId).toBe(r1.id);
      expect(arrowAfter.endBinding?.elementId).toBe(r2.id);

      const { start, end } = getArrowEndpointsGlobal(arrowAfter);
      expectPointNearRect(start, r1After);
      expectPointNearRect(end, r2After);
      // Rendered bound label stays centered along the re-routed arrow
      const positionedLabel = getTextElementWithAccuratePosition(
        labelAfter,
        scene.getNonDeletedElementsMap(),
      );
      const labelCenterY = positionedLabel.y + positionedLabel.height / 2;
      expect(Math.abs(labelCenterY - (start[1] + end[1]) / 2)).toBeLessThan(20);
    });

    it("routes an unselected bound elbow arrow once against final positions in 2 passes with a single triggerUpdate", () => {
      const r1 = API.createElement({
        type: "rectangle",
        id: "elbow-align-r1",
        x: 0,
        y: 220,
        width: 100,
        height: 80,
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "elbow-align-r2",
        x: 280,
        y: 120,
        width: 100,
        height: 80,
      });
      const r3 = API.createElement({
        type: "rectangle",
        id: "elbow-align-r3",
        x: 560,
        y: 0,
        width: 100,
        height: 80,
      });
      const elbow = API.createElement({
        type: "arrow",
        id: "elbow-align-arrow",
        elbowed: true,
        x: 100,
        y: 260,
        width: 180,
        height: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(90, 0),
          pointFrom<LocalPoint>(90, -100),
          pointFrom<LocalPoint>(180, -100),
        ],
      }) as NonDeleted<ExcalidrawElbowArrowElement>;

      API.setElements([r1, r2, r3, elbow]);
      const h = getH();
      const scene = h.scene;
      act(() => {
        bindBindingElement(
          scene.getNonDeletedElement(
            elbow.id,
          ) as NonDeleted<ExcalidrawElbowArrowElement>,
          scene.getNonDeletedElement(
            r1.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          scene,
          h.state.zoom,
        );
        bindBindingElement(
          scene.getNonDeletedElement(
            elbow.id,
          ) as NonDeleted<ExcalidrawElbowArrowElement>,
          scene.getNonDeletedElement(
            r2.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "end",
          scene,
          h.state.zoom,
        );
        updateBoundArrow(
          scene.getNonDeletedElement(
            elbow.id,
          ) as NonDeleted<ExcalidrawElbowArrowElement>,
          scene,
          scene.getNonDeletedElementsMap(),
        );
      });

      API.setSelectedElements([
        scene.getNonDeletedElement(r1.id)!,
        scene.getNonDeletedElement(r2.id)!,
        scene.getNonDeletedElement(r3.id)!,
      ]);

      const triggerSpy = vi.spyOn(scene, "triggerUpdate");
      act(() => {
        alignElements(
          scene.getSelectedElements(h.state),
          { position: "start", axis: "y" },
          scene,
          h.state,
        );
      });
      expect(triggerSpy).toHaveBeenCalledTimes(1);
      triggerSpy.mockRestore();

      const r1After = scene.getNonDeletedElement(r1.id)!;
      const r2After = scene.getNonDeletedElement(r2.id)!;
      const elbowAfter = scene.getNonDeletedElement(
        elbow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;

      expect(r1After.y).toBe(0);
      expect(r2After.y).toBe(0);
      const { start, end } = getArrowEndpointsGlobal(elbowAfter);
      expectPointNearRect(start, r1After);
      expectPointNearRect(end, r2After);
    });

    it("translates a self-contained group with its bound arrow rigidly and unbinds an arrow moved away from an unselected stationary target", () => {
      // 1. Self-contained group [g1, g2, gArrow] aligned with standalone target
      const grp = "self-contained-arrow-group";
      const g1 = API.createElement({
        type: "rectangle",
        id: "grp-r1",
        x: 0,
        y: 200,
        width: 80,
        height: 60,
        groupIds: [grp],
      });
      const g2 = API.createElement({
        type: "rectangle",
        id: "grp-r2",
        x: 200,
        y: 200,
        width: 80,
        height: 60,
        groupIds: [grp],
      });
      const gArrow = API.createElement({
        type: "arrow",
        id: "grp-arrow",
        x: 85,
        y: 230,
        width: 110,
        height: 0,
        groupIds: [grp],
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(55, -25),
          pointFrom<LocalPoint>(110, 0),
        ],
      }) as NonDeleted<ExcalidrawArrowElement>;
      const anchor = API.createElement({
        type: "rectangle",
        id: "grp-anchor",
        x: 400,
        y: 0,
        width: 80,
        height: 60,
      });

      // 2. Stationary unselected target + arrow bound to it, aligned with anchor
      const stationary = API.createElement({
        type: "rectangle",
        id: "stationary-target",
        x: 0,
        y: 400,
        width: 80,
        height: 60,
      });
      const detachedArrow = API.createElement({
        type: "arrow",
        id: "detached-arrow",
        x: 85,
        y: 430,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
      }) as NonDeleted<ExcalidrawArrowElement>;

      API.setElements([g1, g2, gArrow, anchor, stationary, detachedArrow]);
      const h = getH();
      const scene = h.scene;
      act(() => {
        bindBindingElement(
          scene.getNonDeletedElement(
            gArrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElement(
            g1.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          scene,
          h.state.zoom,
        );
        bindBindingElement(
          scene.getNonDeletedElement(
            gArrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElement(
            g2.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "end",
          scene,
          h.state.zoom,
        );
        bindBindingElement(
          scene.getNonDeletedElement(
            detachedArrow.id,
          ) as NonDeleted<ExcalidrawArrowElement>,
          scene.getNonDeletedElement(
            stationary.id,
          ) as NonDeleted<ExcalidrawBindableElement>,
          "orbit",
          "start",
          scene,
          h.state.zoom,
        );
      });

      const midPointBefore = (
        scene.getNonDeletedElement(
          gArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>
      ).points[1];

      API.setSelectedElements([
        scene.getNonDeletedElement(g1.id)!,
        scene.getNonDeletedElement(g2.id)!,
        scene.getNonDeletedElement(gArrow.id)!,
        scene.getNonDeletedElement(anchor.id)!,
        scene.getNonDeletedElement(detachedArrow.id)!,
      ]);

      API.executeAction(actionAlignTop);

      const gArrowAfter = scene.getNonDeletedElement(
        gArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      expect(gArrowAfter.startBinding?.elementId).toBe(g1.id);
      expect(gArrowAfter.endBinding?.elementId).toBe(g2.id);
      expect(gArrowAfter.points[1]).toEqual(midPointBefore);
      const { start, end } = getArrowEndpointsGlobal(gArrowAfter);
      expectPointNearRect(start, scene.getNonDeletedElement(g1.id)!);
      expectPointNearRect(end, scene.getNonDeletedElement(g2.id)!);

      // Arrow moved away from unselected stationary target aligns its bbox top to 0 and cleanly unbinds
      const detachedAfter = scene.getNonDeletedElement(
        detachedArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      expect(getCommonBoundingBox([detachedAfter]).minY).toBeCloseTo(0, 5);
      expect(detachedAfter.startBinding).toBeNull();
      expect(
        scene.getNonDeletedElement(stationary.id)?.boundElements ?? [],
      ).toEqual([]);
    });

    it("does not allow align shortcuts or actions to detach frames from their children or run on < 2 units (#75)", () => {
      const { h } = window;
      const frame = API.createElement({
        type: "frame",
        id: "align-frame-75",
        x: 200,
        y: 200,
        width: 240,
        height: 180,
      });
      const child = API.createElement({
        type: "rectangle",
        id: "align-child-75",
        x: 230,
        y: 230,
        width: 80,
        height: 60,
        frameId: frame.id,
      });
      const external = API.createElement({
        type: "rectangle",
        id: "align-ext-75",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
      });

      API.updateScene({
        elements: [child, frame, external],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([frame, external]);

      const undoCountBefore = h.history.undoStack.length;
      const frameVersionBefore = h.elements.find(
        (el) => el.id === frame.id,
      )!.version;

      Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
        Keyboard.keyPress(KEYS.ARROW_LEFT);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);
        Keyboard.keyPress(KEYS.ARROW_UP);
        Keyboard.keyPress(KEYS.ARROW_DOWN);
      });
      API.executeAction(actionAlignLeft);
      API.executeAction(actionAlignRight);
      API.executeAction(actionAlignTop);
      API.executeAction(actionAlignBottom);
      API.executeAction(actionAlignVerticallyCentered);
      API.executeAction(actionAlignHorizontallyCentered);

      const liveFrame = h.elements.find((el) => el.id === frame.id)!;
      const liveChild = h.elements.find((el) => el.id === child.id)!;
      const liveExt = h.elements.find((el) => el.id === external.id)!;
      expect({ x: liveFrame.x, y: liveFrame.y }).toEqual({ x: 200, y: 200 });
      expect({
        x: liveChild.x,
        y: liveChild.y,
        frameId: liveChild.frameId,
      }).toEqual({
        x: 230,
        y: 230,
        frameId: frame.id,
      });
      expect({ x: liveExt.x, y: liveExt.y }).toEqual({ x: 0, y: 0 });
      expect(liveFrame.version).toBe(frameVersionBefore);
      expect(h.history.undoStack.length).toBe(undoCountBefore);

      // Single selected element (< 2 layout groups) must also be a no-op with no undo entry
      API.setSelectedElements([external]);
      const undoCountSingleBefore = h.history.undoStack.length;
      Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
        Keyboard.keyPress(KEYS.ARROW_LEFT);
      });
      API.executeAction(actionAlignLeft);
      expect(h.history.undoStack.length).toBe(undoCountSingleBefore);
    });
  });
});
