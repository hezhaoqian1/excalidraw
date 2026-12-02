import clsx from "clsx";
import debounce from "lodash.debounce";
import { Fragment, memo, useEffect, useMemo, useRef, useState } from "react";

import {
  CLASSES,
  EVENT,
  FONT_FAMILY,
  FRAME_STYLE,
  getLineHeight,
} from "@excalidraw/common";

import {
  getCommonBounds,
  isElementCompletelyInViewport,
} from "@excalidraw/element";

import { measureText } from "@excalidraw/element";

import {
  KEYS,
  randomInteger,
  addEventListener,
  getFontString,
} from "@excalidraw/common";

import { newTextElement } from "@excalidraw/element";
import { isTextElement, isFrameLikeElement } from "@excalidraw/element";

import { getDefaultFrameName } from "@excalidraw/element/frame";

import type { RenderEnvironment } from "@excalidraw/element";
import type {
  ExcalidrawFrameLikeElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";

import { atom, useAtom } from "../editor-jotai";

import { useStable } from "../hooks/useStable";
import { t } from "../i18n";

import { useApp, useExcalidrawSetAppState } from "./App";
import { Button } from "./Button";
import { TextField } from "./TextField";
import {
  collapseDownIcon,
  upIcon,
  searchIcon,
  frameToolIcon,
  TextIcon,
} from "./icons";

import "./SearchMenu.scss";

import type { AppClassProperties, SearchMatch } from "../types";

const searchQueryAtom = atom<string>("");
export const searchItemInFocusAtom = atom<number | null>(null);

const SEARCH_DEBOUNCE = 350;

type SearchMatchItem = {
  element: ExcalidrawTextElement | ExcalidrawFrameLikeElement;
  searchQuery: SearchQuery;
  index: number;
  preview: {
    indexInSearchQuery: number;
    previewText: string;
    moreBefore: boolean;
    moreAfter: boolean;
  };
  matchedLines: SearchMatch["matchedLines"];
};

type SearchMatches = {
  nonce: number | null;
  items: SearchMatchItem[];
};

export type SearchQuery = string & { _brand: "SearchQuery" };

const buildAppStateSearchMatches = (
  matchItems: SearchMatchItem[],
  focusIndex: number | null,
) => {
  if (!matchItems.length) {
    return null;
  }
  const validFocusIndex =
    focusIndex !== null && focusIndex >= 0 && focusIndex < matchItems.length
      ? focusIndex
      : null;
  return {
    focusedId:
      validFocusIndex !== null
        ? matchItems[validFocusIndex]?.element.id ?? null
        : null,
    matches: matchItems.map((searchMatch, index) => ({
      id: searchMatch.element.id,
      focus: index === validFocusIndex,
      matchedLines: searchMatch.matchedLines,
    })),
  };
};

export const SearchMenu = () => {
  const app = useApp();
  const setAppState = useExcalidrawSetAppState();

  const searchInputRef = useRef<HTMLInputElement>(null);

  const [inputValue, setInputValue] = useAtom(searchQueryAtom);
  const searchQuery = inputValue.trim() as SearchQuery;

  const [isSearching, setIsSearching] = useState(false);

  const [searchMatches, setSearchMatches] = useState<SearchMatches>({
    nonce: null,
    items: [],
  });
  const searchedQueryRef = useRef<SearchQuery | null>(null);
  const lastSceneNonceRef = useRef<number | undefined>(undefined);
  const isMountedRef = useRef(true);

  const [focusIndex, setFocusIndex] = useAtom(searchItemInFocusAtom);
  const focusIndexRef = useRef(focusIndex);
  focusIndexRef.current = focusIndex;
  const elementsMap = app.scene.getNonDeletedElementsMap();

  const debouncedSearch = useMemo(
    () =>
      debounce(
        (
          query: SearchQuery,
          cb: (
            matchItems: SearchMatchItem[],
            initialFocusIndex: number | null,
          ) => void,
        ) => {
          executeSearch(query, app, cb);
        },
        SEARCH_DEBOUNCE,
      ),
    [app],
  );

  useEffect(() => {
    if (isSearching) {
      return;
    }
    if (
      searchQuery !== searchedQueryRef.current ||
      app.scene.getSceneNonce() !== lastSceneNonceRef.current
    ) {
      const isNewQuery = searchQuery !== searchedQueryRef.current;
      if (searchQuery === "") {
        debouncedSearch.cancel();
        if (searchedQueryRef.current !== searchQuery) {
          setSearchMatches({
            nonce: randomInteger(),
            items: [],
          });
          setFocusIndex(null);
        }
        searchedQueryRef.current = searchQuery;
        lastSceneNonceRef.current = app.scene.getSceneNonce();
        setAppState((state) =>
          state.searchMatches ? { searchMatches: null } : null,
        );
        return;
      }

      if (isNewQuery) {
        searchedQueryRef.current = null;
      }
      debouncedSearch(searchQuery, (matchItems, initialFocusIndex) => {
        if (!isMountedRef.current) {
          return;
        }
        const prevFocusIndex = focusIndexRef.current;
        const nextFocusIndex =
          matchItems.length === 0
            ? null
            : prevFocusIndex === null
            ? isNewQuery
              ? initialFocusIndex
              : null
            : Math.min(Math.max(prevFocusIndex, 0), matchItems.length - 1);

        setSearchMatches({
          nonce: randomInteger(),
          items: matchItems,
        });
        setFocusIndex(nextFocusIndex);
        searchedQueryRef.current = searchQuery;
        lastSceneNonceRef.current = app.scene.getSceneNonce();
        setAppState({
          searchMatches: buildAppStateSearchMatches(matchItems, nextFocusIndex),
        });
      });
    }
  }, [
    isSearching,
    searchQuery,
    elementsMap,
    app,
    debouncedSearch,
    setAppState,
    setFocusIndex,
  ]);

  const goToNextItem = () => {
    if (searchMatches.items.length > 0) {
      setFocusIndex((focusIndex) => {
        if (focusIndex === null || focusIndex < 0) {
          return 0;
        }

        return (focusIndex + 1) % searchMatches.items.length;
      });
    }
  };

  const goToPreviousItem = () => {
    if (searchMatches.items.length > 0) {
      setFocusIndex((focusIndex) => {
        if (focusIndex === null || focusIndex < 0) {
          return 0;
        }

        return focusIndex - 1 < 0
          ? searchMatches.items.length - 1
          : Math.min(focusIndex - 1, searchMatches.items.length - 1);
      });
    }
  };

  useEffect(() => {
    setAppState((state) => {
      if (!state.searchMatches) {
        return null;
      }

      const focusedId =
        focusIndex !== null
          ? state.searchMatches?.matches[focusIndex]?.id || null
          : null;

      return {
        searchMatches: {
          focusedId,
          matches: state.searchMatches.matches.map((match, index) => {
            if (index === focusIndex) {
              return { ...match, focus: true };
            }
            return { ...match, focus: false };
          }),
        },
      };
    });
  }, [focusIndex, setAppState]);

  useEffect(() => {
    if (searchMatches.items.length > 0 && focusIndex !== null) {
      const match = searchMatches.items[focusIndex];

      if (match) {
        const zoomValue = app.state.zoom.value;

        const matchAsElement = newTextElement({
          text: match.searchQuery,
          x: match.element.x + (match.matchedLines[0]?.offsetX ?? 0),
          y: match.element.y + (match.matchedLines[0]?.offsetY ?? 0),
          width: match.matchedLines[0]?.width,
          height: match.matchedLines[0]?.height,
          fontSize: isFrameLikeElement(match.element)
            ? FRAME_STYLE.nameFontSize
            : match.element.fontSize,
          fontFamily: isFrameLikeElement(match.element)
            ? FONT_FAMILY.Assistant
            : match.element.fontFamily,
        });

        const FONT_SIZE_LEGIBILITY_THRESHOLD = 14;

        const fontSize = matchAsElement.fontSize;
        const isTextTiny =
          fontSize * zoomValue < FONT_SIZE_LEGIBILITY_THRESHOLD;

        if (
          !isElementCompletelyInViewport(
            [matchAsElement],
            app.canvas.width / app.ownerWindow.devicePixelRatio,
            app.canvas.height / app.ownerWindow.devicePixelRatio,
            {
              offsetLeft: app.state.offsetLeft,
              offsetTop: app.state.offsetTop,
              scrollX: app.state.scrollX,
              scrollY: app.state.scrollY,
              zoom: app.state.zoom,
            },
            app.scene.getNonDeletedElementsMap(),
            app.viewport.getOffsets(),
          ) ||
          isTextTiny
        ) {
          // tiny, illegible text fills the viewport so it becomes readable;
          // otherwise just fit the match into view (capped at 100%)
          const behavior =
            isTextTiny && fontSize < FONT_SIZE_LEGIBILITY_THRESHOLD
              ? "contain"
              : "scale-down";

          app.viewport.setViewport({
            target: getCommonBounds([matchAsElement]),
            fit: behavior,
            animation: { duration: 300 },
            offsets: { ui: true },
          });
        }
      }
    }
  }, [focusIndex, searchMatches, app]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      debouncedSearch.cancel();
      setFocusIndex(null);
      searchedQueryRef.current = null;
      lastSceneNonceRef.current = undefined;
      setAppState({
        searchMatches: null,
      });
      setIsSearching(false);
    };
  }, [debouncedSearch, setAppState, setFocusIndex]);

  const stableState = useStable({
    goToNextItem,
    goToPreviousItem,
    searchMatches,
  });

  useEffect(() => {
    const eventHandler = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.key === KEYS.ESCAPE &&
        !app.state.openDialog &&
        !app.state.openPopup
      ) {
        event.preventDefault();
        event.stopPropagation();
        setAppState({
          openSidebar: null,
        });
        return;
      }

      if (event[KEYS.CTRL_OR_CMD] && event.key === KEYS.F) {
        event.preventDefault();
        event.stopPropagation();

        if (app.state.openDialog) {
          return;
        }

        if (!searchInputRef.current?.matches(":focus")) {
          if (app.state.openDialog) {
            setAppState({
              openDialog: null,
            });
          }
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
      }

      if (
        target instanceof app.ownerWindow.HTMLElement &&
        target.closest(".layer-ui__search")
      ) {
        if (stableState.searchMatches.items.length) {
          if (event.key === KEYS.ENTER) {
            event.stopPropagation();
            stableState.goToNextItem();
          }

          if (event.key === KEYS.ARROW_UP) {
            event.stopPropagation();
            stableState.goToPreviousItem();
          } else if (event.key === KEYS.ARROW_DOWN) {
            event.stopPropagation();
            stableState.goToNextItem();
          }
        }
      }
    };

    // `capture` needed to prevent firing on initial open from App.tsx,
    // as well as to handle events before App ones
    return addEventListener(app.ownerWindow, EVENT.KEYDOWN, eventHandler, {
      capture: true,
      passive: false,
    });
  }, [setAppState, stableState, app]);

  const matchCount = `${searchMatches.items.length} ${
    searchMatches.items.length === 1
      ? t("search.singleResult")
      : t("search.multipleResults")
  }`;

  return (
    <div className="layer-ui__search">
      <div className="layer-ui__search-header">
        <TextField
          className={CLASSES.SEARCH_MENU_INPUT_WRAPPER}
          value={inputValue}
          ref={searchInputRef}
          placeholder={t("search.placeholder")}
          icon={searchIcon}
          onChange={(value) => {
            setInputValue(value);
            const nextQuery = value.trim() as SearchQuery;
            if (nextQuery === "") {
              debouncedSearch.cancel();
              setSearchMatches({
                nonce: randomInteger(),
                items: [],
              });
              setFocusIndex(null);
              searchedQueryRef.current = nextQuery;
              lastSceneNonceRef.current = app.scene.getSceneNonce();
              setAppState({
                searchMatches: null,
              });
              setIsSearching(false);
              return;
            }
            setIsSearching(true);
            debouncedSearch(nextQuery, (matchItems, index) => {
              if (!isMountedRef.current) {
                return;
              }
              setSearchMatches({
                nonce: randomInteger(),
                items: matchItems,
              });
              setFocusIndex(index);
              searchedQueryRef.current = nextQuery;
              lastSceneNonceRef.current = app.scene.getSceneNonce();
              setAppState({
                searchMatches: buildAppStateSearchMatches(matchItems, index),
              });

              setIsSearching(false);
            });
          }}
          selectOnRender
        />
      </div>

      <div className="layer-ui__search-count">
        {searchMatches.items.length > 0 && (
          <>
            {focusIndex !== null &&
            focusIndex >= 0 &&
            focusIndex < searchMatches.items.length ? (
              <div>
                {focusIndex + 1} / {matchCount}
              </div>
            ) : (
              <div>{matchCount}</div>
            )}
            <div className="result-nav">
              <Button
                onSelect={() => {
                  goToNextItem();
                }}
                className="result-nav-btn"
              >
                {collapseDownIcon}
              </Button>
              <Button
                onSelect={() => {
                  goToPreviousItem();
                }}
                className="result-nav-btn"
              >
                {upIcon}
              </Button>
            </div>
          </>
        )}

        {searchMatches.items.length === 0 &&
          searchQuery &&
          searchedQueryRef.current && (
            <div style={{ margin: "1rem auto" }}>{t("search.noMatch")}</div>
          )}
      </div>

      <MatchList
        matches={searchMatches}
        onItemClick={setFocusIndex}
        focusIndex={focusIndex}
        searchQuery={searchQuery}
      />
    </div>
  );
};

const ListItem = (props: {
  preview: SearchMatchItem["preview"];
  searchQuery: SearchQuery;
  highlighted: boolean;
  onClick?: () => void;
}) => {
  const preview = [
    props.preview.moreBefore ? "..." : "",
    props.preview.previewText.slice(0, props.preview.indexInSearchQuery),
    props.preview.previewText.slice(
      props.preview.indexInSearchQuery,
      props.preview.indexInSearchQuery + props.searchQuery.length,
    ),
    props.preview.previewText.slice(
      props.preview.indexInSearchQuery + props.searchQuery.length,
    ),
    props.preview.moreAfter ? "..." : "",
  ];

  return (
    <div
      tabIndex={-1}
      className={clsx("layer-ui__result-item", {
        active: props.highlighted,
      })}
      onClick={props.onClick}
      ref={(ref) => {
        if (props.highlighted) {
          ref?.scrollIntoView({ behavior: "auto", block: "nearest" });
        }
      }}
    >
      <div className="preview-text">
        {preview.flatMap((text, idx) => (
          <Fragment key={idx}>{idx === 2 ? <b>{text}</b> : text}</Fragment>
        ))}
      </div>
    </div>
  );
};

interface MatchListProps {
  matches: SearchMatches;
  onItemClick: (index: number) => void;
  focusIndex: number | null;
  searchQuery: SearchQuery;
}

const MatchListBase = (props: MatchListProps) => {
  const frameNameMatches = useMemo(
    () =>
      props.matches.items.filter((match) => isFrameLikeElement(match.element)),
    [props.matches],
  );

  const textMatches = useMemo(
    () => props.matches.items.filter((match) => isTextElement(match.element)),
    [props.matches],
  );

  return (
    <div>
      {frameNameMatches.length > 0 && (
        <div className="layer-ui__search-result-container">
          <div className="layer-ui__search-result-title">
            <div className="title-icon">{frameToolIcon}</div>
            <div>{t("search.frames")}</div>
          </div>
          {frameNameMatches.map((searchMatch, index) => (
            <ListItem
              key={searchMatch.element.id + searchMatch.index}
              searchQuery={props.searchQuery}
              preview={searchMatch.preview}
              highlighted={index === props.focusIndex}
              onClick={() => props.onItemClick(index)}
            />
          ))}

          {textMatches.length > 0 && <div className="layer-ui__divider" />}
        </div>
      )}

      {textMatches.length > 0 && (
        <div className="layer-ui__search-result-container">
          <div className="layer-ui__search-result-title">
            <div className="title-icon">{TextIcon}</div>
            <div>{t("search.texts")}</div>
          </div>
          {textMatches.map((searchMatch, index) => (
            <ListItem
              key={searchMatch.element.id + searchMatch.index}
              searchQuery={props.searchQuery}
              preview={searchMatch.preview}
              highlighted={index + frameNameMatches.length === props.focusIndex}
              onClick={() => props.onItemClick(index + frameNameMatches.length)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const areEqual = (prevProps: MatchListProps, nextProps: MatchListProps) => {
  return (
    prevProps.matches.nonce === nextProps.matches.nonce &&
    prevProps.focusIndex === nextProps.focusIndex
  );
};

const MatchList = memo(MatchListBase, areEqual);

const getMatchPreview = (
  text: string,
  index: number,
  searchQuery: SearchQuery,
) => {
  const WORDS_BEFORE = 2;
  const WORDS_AFTER = 5;

  const substrBeforeQuery = text.slice(0, index);
  const wordsBeforeQuery = substrBeforeQuery.split(/\s+/);
  // text = "small", query = "mall", not complete before
  // text = "small", query = "smal", complete before
  const isQueryCompleteBefore = substrBeforeQuery.endsWith(" ");
  const startWordIndex =
    wordsBeforeQuery.length -
    WORDS_BEFORE -
    1 -
    (isQueryCompleteBefore ? 0 : 1);
  let wordsBeforeAsString =
    wordsBeforeQuery.slice(startWordIndex <= 0 ? 0 : startWordIndex).join(" ") +
    (isQueryCompleteBefore ? " " : "");

  const MAX_ALLOWED_CHARS = 20;

  wordsBeforeAsString =
    wordsBeforeAsString.length > MAX_ALLOWED_CHARS
      ? wordsBeforeAsString.slice(-MAX_ALLOWED_CHARS)
      : wordsBeforeAsString;

  const substrAfterQuery = text.slice(index + searchQuery.length);
  const wordsAfter = substrAfterQuery.split(/\s+/);
  // text = "small", query = "mall", complete after
  // text = "small", query = "smal", not complete after
  const isQueryCompleteAfter = !substrAfterQuery.startsWith(" ");
  const numberOfWordsToTake = isQueryCompleteAfter
    ? WORDS_AFTER + 1
    : WORDS_AFTER;
  const wordsAfterAsString =
    (isQueryCompleteAfter ? "" : " ") +
    wordsAfter.slice(0, numberOfWordsToTake).join(" ");

  return {
    indexInSearchQuery: wordsBeforeAsString.length,
    previewText: wordsBeforeAsString + searchQuery + wordsAfterAsString,
    moreBefore: startWordIndex > 0,
    moreAfter: wordsAfter.length > numberOfWordsToTake,
  };
};

const normalizeWrappedText = (
  wrappedText: string,
  originalText: string,
): string => {
  const wrappedLines = wrappedText.split("\n");
  const normalizedLines: string[] = [];
  let originalIndex = 0;

  for (let i = 0; i < wrappedLines.length; i++) {
    let currentLine = wrappedLines[i];
    const nextLine = wrappedLines[i + 1];
    const searchStartIndex = originalIndex + currentLine.length;

    if (nextLine) {
      const nextLineIndexInOriginal = originalText.indexOf(
        nextLine,
        searchStartIndex,
      );

      if (nextLineIndexInOriginal > searchStartIndex) {
        currentLine += " ".repeat(nextLineIndexInOriginal - searchStartIndex);
      }
    }

    normalizedLines.push(currentLine);
    originalIndex = originalIndex + currentLine.length;
  }

  return normalizedLines.join("\n");
};

type PreparedTextSearchLayout = {
  font: ReturnType<typeof getFontString>;
  lineIndexRanges: Array<{
    line: string;
    startIndex: number;
    endIndex: number;
    lineNumber: number;
  }>;
  lineWidths: Array<number | undefined> | null;
  emptyLineHeight: number | null;
  wordMetricsCache: Map<string, { width: number; height: number }>;
};

const prepareTextSearchLayout = (
  textElement: ExcalidrawTextElement,
): PreparedTextSearchLayout => {
  const normalizedText = normalizeWrappedText(
    textElement.text,
    textElement.originalText,
  );
  const lines = normalizedText.split("\n");
  const lineIndexRanges = new Array<{
    line: string;
    startIndex: number;
    endIndex: number;
    lineNumber: number;
  }>(lines.length);
  let currentIndex = 0;

  for (let lineNumber = 0; lineNumber < lines.length; lineNumber++) {
    const line = lines[lineNumber];
    const startIndex = currentIndex;
    const endIndex = startIndex + line.length - 1;
    lineIndexRanges[lineNumber] = {
      line,
      startIndex,
      endIndex,
      lineNumber,
    };
    currentIndex = endIndex + 1;
  }

  return {
    font: getFontString(textElement),
    lineIndexRanges,
    lineWidths:
      textElement.textAlign !== "left"
        ? new Array<number | undefined>(lines.length)
        : null,
    emptyLineHeight: null,
    wordMetricsCache: new Map(),
  };
};

const getMatchedLinesFromLayout = (
  layout: PreparedTextSearchLayout,
  textElement: ExcalidrawTextElement,
  searchQuery: SearchQuery,
  index: number,
  cursor: { lineIdx: number },
  renderEnvironment?: RenderEnvironment,
) => {
  const { font, lineIndexRanges, lineWidths, wordMetricsCache } = layout;
  let startIndex = index;
  let remainingQuery = textElement.originalText.slice(
    index,
    index + searchQuery.length,
  );
  const matchedLines: SearchMatch["matchedLines"] = [];

  // Advance monotonic line cursor to the first line that can contain `index`.
  let lineIdx = cursor.lineIdx;
  while (
    lineIdx < lineIndexRanges.length &&
    lineIndexRanges[lineIdx].endIndex < startIndex
  ) {
    lineIdx++;
  }
  cursor.lineIdx = lineIdx;

  for (let i = lineIdx; i < lineIndexRanges.length; i++) {
    if (remainingQuery === "") {
      break;
    }

    const lineIndexRange = lineIndexRanges[i];
    if (
      startIndex >= lineIndexRange.startIndex &&
      startIndex <= lineIndexRange.endIndex
    ) {
      const matchCapacity = lineIndexRange.endIndex + 1 - startIndex;
      const textToStart = lineIndexRange.line.slice(
        0,
        startIndex - lineIndexRange.startIndex,
      );

      const matchedWord = remainingQuery.slice(0, matchCapacity);
      remainingQuery = remainingQuery.slice(matchCapacity);

      let offsetWidth: number;
      let offsetHeight: number;
      if (textToStart === "") {
        // measureText returns a non-zero width for the empty string
        // which is not what we're after here, hence the check and the correction
        if (layout.emptyLineHeight === null) {
          layout.emptyLineHeight = measureText(
            "",
            font,
            textElement.lineHeight,
            renderEnvironment,
          ).height;
        }
        offsetWidth = 0;
        offsetHeight = layout.emptyLineHeight;
      } else {
        const offset = measureText(
          textToStart,
          font,
          textElement.lineHeight,
          renderEnvironment,
        );
        offsetWidth = offset.width;
        offsetHeight = offset.height;
      }

      if (lineWidths !== null && lineIndexRange.line.length > 0) {
        let lineWidth = lineWidths[i];
        if (lineWidth === undefined) {
          lineWidth = measureText(
            lineIndexRange.line,
            font,
            textElement.lineHeight,
            renderEnvironment,
          ).width;
          lineWidths[i] = lineWidth;
        }

        const spaceToStart =
          textElement.textAlign === "center"
            ? (textElement.width - lineWidth) / 2
            : textElement.width - lineWidth;
        offsetWidth += spaceToStart;
      }

      let wordMetrics = wordMetricsCache.get(matchedWord);
      if (!wordMetrics) {
        wordMetrics = measureText(
          matchedWord,
          font,
          textElement.lineHeight,
          renderEnvironment,
        );
        wordMetricsCache.set(matchedWord, wordMetrics);
      }

      const offsetX = offsetWidth;
      const offsetY = lineIndexRange.lineNumber * offsetHeight;

      matchedLines.push({
        offsetX,
        offsetY,
        width: wordMetrics.width,
        height: wordMetrics.height,
        showOnCanvas: true,
      });

      startIndex += matchCapacity;
    }
  }

  return matchedLines;
};

const FRAME_NAME_FONT = getFontString({
  fontSize: FRAME_STYLE.nameFontSize,
  fontFamily: FONT_FAMILY.Assistant,
});
const FRAME_NAME_LINE_HEIGHT = getLineHeight(FONT_FAMILY.Assistant);

const getMatchInFrame = (
  frame: ExcalidrawFrameLikeElement,
  searchQuery: SearchQuery,
  index: number,
  zoomValue: number,
  renderEnvironment?: RenderEnvironment,
): SearchMatch["matchedLines"] => {
  const text = frame.name ?? getDefaultFrameName(frame);
  const matchedText = text.slice(index, index + searchQuery.length);
  const prefixText = text.slice(0, index);

  const offset = measureText(
    prefixText,
    FRAME_NAME_FONT,
    FRAME_NAME_LINE_HEIGHT,
    renderEnvironment,
  );

  // Correct non-zero width for empty string
  if (prefixText === "") {
    offset.width = 0;
  }

  const matchedMetrics = measureText(
    matchedText,
    FRAME_NAME_FONT,
    FRAME_NAME_LINE_HEIGHT,
    renderEnvironment,
  );

  const offsetX = offset.width;
  const offsetY = -offset.height - FRAME_STYLE.strokeWidth;
  const width = matchedMetrics.width;

  return [
    {
      offsetX,
      offsetY,
      width,
      height: matchedMetrics.height,
      showOnCanvas: offsetX + width <= frame.width * zoomValue,
    },
  ];
};

const escapeSpecialCharacters = (string: string) => {
  return string.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
};

export const executeSearch = (
  searchQuery: SearchQuery,
  app: AppClassProperties,
  cb: (matchItems: SearchMatchItem[], focusIndex: number | null) => void,
) => {
  if (!searchQuery || searchQuery === "") {
    cb([], null);
    return;
  }

  const elements = app.scene.getNonDeletedElements();
  const regex = new RegExp(escapeSpecialCharacters(searchQuery), "gi");
  const matchedTexts: ExcalidrawTextElement[] = [];
  const matchedFrames: ExcalidrawFrameLikeElement[] = [];

  // Filter matching texts & frames in a single pass before sorting only the
  // matched subsets (preserving exact y-order stability).
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (isTextElement(el)) {
      regex.lastIndex = 0;
      if (regex.test(el.originalText)) {
        matchedTexts.push(el);
      }
    } else if (isFrameLikeElement(el)) {
      regex.lastIndex = 0;
      const name = el.name ?? getDefaultFrameName(el);
      if (regex.test(name)) {
        matchedFrames.push(el);
      }
    }
  }

  if (matchedTexts.length === 0 && matchedFrames.length === 0) {
    cb([], null);
    return;
  }

  if (matchedTexts.length > 1) {
    matchedTexts.sort((a, b) => a.y - b.y);
  }
  if (matchedFrames.length > 1) {
    matchedFrames.sort((a, b) => a.y - b.y);
  }

  const textMatches: SearchMatchItem[] = [];

  for (let i = 0; i < matchedTexts.length; i++) {
    const textEl = matchedTexts[i];
    const text = textEl.originalText;
    const layout = prepareTextSearchLayout(textEl);
    const cursor = { lineIdx: 0 };
    regex.lastIndex = 0;
    let match: RegExpExecArray | null = null;

    while ((match = regex.exec(text)) !== null) {
      const preview = getMatchPreview(text, match.index, searchQuery);
      const matchedLines = getMatchedLinesFromLayout(
        layout,
        textEl,
        searchQuery,
        match.index,
        cursor,
        app.renderEnvironment,
      );

      if (matchedLines.length > 0) {
        textMatches.push({
          element: textEl,
          searchQuery,
          preview,
          index: match.index,
          matchedLines,
        });
      }
    }
  }

  const frameMatches: SearchMatchItem[] = [];
  const zoomValue = app.state.zoom.value;

  for (let i = 0; i < matchedFrames.length; i++) {
    const frame = matchedFrames[i];
    const name = frame.name ?? getDefaultFrameName(frame);
    regex.lastIndex = 0;
    let match: RegExpExecArray | null = null;

    while ((match = regex.exec(name)) !== null) {
      const preview = getMatchPreview(name, match.index, searchQuery);
      const matchedLines = getMatchInFrame(
        frame,
        searchQuery,
        match.index,
        zoomValue,
        app.renderEnvironment,
      );

      if (matchedLines.length > 0) {
        frameMatches.push({
          element: frame,
          searchQuery,
          preview,
          index: match.index,
          matchedLines,
        });
      }
    }
  }

  // putting frame matches first
  const matchItems: SearchMatchItem[] =
    frameMatches.length === 0
      ? textMatches
      : textMatches.length === 0
      ? frameMatches
      : [...frameMatches, ...textMatches];

  if (matchItems.length === 0) {
    cb(matchItems, null);
    return;
  }

  const visibleIds = new Set<string>();
  const visibleElements = app.visibleElements;
  for (let i = 0; i < visibleElements.length; i++) {
    visibleIds.add(visibleElements[i].id);
  }

  let focusIndex: number | null = null;
  for (let i = 0; i < matchItems.length; i++) {
    if (visibleIds.has(matchItems[i].element.id)) {
      focusIndex = i;
      break;
    }
  }

  cb(matchItems, focusIndex);
};
