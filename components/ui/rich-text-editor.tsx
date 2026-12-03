'use client';

import { $generateHtmlFromNodes, $generateNodesFromDOM } from '@lexical/html';
import {
  $createLinkNode,
  $isLinkNode,
  $toggleLink,
  AutoLinkNode,
  autoLinkUrlMatcher,
  LinkNode,
} from '@lexical/link';
import {
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { AutoLinkPlugin } from '@lexical/react/LexicalAutoLinkPlugin';
import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import {
  HorizontalRuleNode,
  INSERT_HORIZONTAL_RULE_COMMAND,
} from '@lexical/react/LexicalHorizontalRuleNode';
import { HorizontalRulePlugin } from '@lexical/react/LexicalHorizontalRulePlugin';
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import {
  $getSelectionStyleValueForProperty,
  $patchStyleText,
} from '@lexical/selection';
import { $findMatchingParent, mergeRegister } from '@lexical/utils';
import {
  $createNodeSelection,
  $createParagraphNode,
  $createTextNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $insertNodes,
  $isDecoratorNode,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  type BaseSelection,
  COMMAND_PRIORITY_LOW,
  createCommand,
  type DOMConversionMap,
  FORMAT_TEXT_COMMAND,
  KEY_MODIFIER_COMMAND,
  type LexicalEditor,
  TextNode,
} from 'lexical';
import {
  Bold,
  FileText,
  ImageIcon,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Settings2,
  Underline,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { FilePickerDialog } from '@/components/locations/file-picker-dialog';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field-error';
import { fieldClass, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  CONTENT_FONT_SIZES,
  DEFAULT_FONT_SIZE,
  FONT_SIZE_LABELS,
} from '@/lib/content-sections';
import type { FileLimits } from '@/lib/files';
import type { EditorFile } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  $createFileImageNode,
  $isFileImageNode,
  type FileImageProps,
  FileImageNode,
} from './rich-text/file-image-node';
import {
  ImageOptionsDialog,
  type ImageOptions,
} from './rich-text/image-options-dialog';

/** Opt-in long-form tools: text size, rule, and the location's file library. */
export type RichTextContentOptions = {
  locationId: string;
  files: EditorFile[];
  limits: FileLimits;
};

/**
 * Lexical rich-text field for a plain <form>: the HTML rides along in a
 * hidden input named `name`. Output is whatever Lexical exports — always
 * sanitize it on the server (lib/rich-text.ts) before storing or rendering.
 *
 * `content` turns on the long-form toolbar (location About/History): text
 * size, underline, numbered lists, horizontal rule, images and PDF links from
 * the location's Files. Without it: bold, italic, link, bulleted list.
 *
 * Label it with `labelledBy` (the contenteditable isn't a labelable element,
 * so <Label htmlFor> won't reach it). Remount (change `key`) to reset.
 */
export function RichTextEditor({
  id,
  name,
  defaultValue,
  labelledBy,
  describedBy,
  invalid,
  onChange,
  content,
}: {
  id: string;
  name: string;
  defaultValue?: string | null;
  labelledBy: string;
  describedBy?: string;
  invalid?: boolean;
  /** Fires on user edits only (not on the initial load). */
  onChange?: () => void;
  content?: RichTextContentOptions;
}) {
  const [html, setHtml] = useState(defaultValue ?? '');

  return (
    <LexicalComposer
      initialConfig={{
        namespace: id,
        // No theme classes: they'd only be stripped by the sanitizer.
        theme: {},
        nodes: [
          LinkNode,
          AutoLinkNode,
          ListNode,
          ListItemNode,
          ...(content ? [HorizontalRuleNode, FileImageNode] : []),
        ],
        // Lexical exports text size as an inline font-size but doesn't read
        // it back: restore it on load.
        html: content ? { import: fontSizeImport() } : undefined,
        onError: (error) => {
          throw error;
        },
      }}
    >
      <div className="flex flex-col gap-2">
        <Toolbar editorId={id} content={content} />
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              id={id}
              ariaLabelledBy={labelledBy}
              ariaDescribedBy={describedBy}
              ariaInvalid={invalid || undefined}
              ariaMultiline
              className={cn(
                fieldClass,
                'rich-text [overflow-wrap:anywhere]',
                content
                  ? 'rich-content min-h-64 flow-root text-base'
                  : 'min-h-28',
              )}
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        {/* Below the text, apart from the formatting tools above it. */}
        {content && <SelectedImageBar />}
      </div>
      <input type="hidden" name={name} value={html} />
      <HistoryPlugin />
      <ListPlugin />
      {content && <HorizontalRulePlugin />}
      <LinkPlugin validateUrl={isWebUrl} />
      <AutoLinkPlugin matchers={[autoLinkUrlMatcher]} />
      <InitialHtmlPlugin html={defaultValue ?? ''} />
      <OnChangePlugin
        // The initial load is tagged history-merge, so it's skipped here and
        // doesn't mark the form dirty.
        ignoreSelectionChange
        onChange={(editorState, editor) => {
          editorState.read(() => setHtml($generateHtmlFromNodes(editor)));
          onChange?.();
        }}
      />
    </LexicalComposer>
  );
}

/** Tags TextNode.exportDOM can put an inline style on. */
const STYLED_TAGS = ['span', 'strong', 'em', 'b', 'i', 'u', 's'];

/** Lexical's own text conversions, plus `font-size` copied onto the text. */
function fontSizeImport(): DOMConversionMap {
  const base = TextNode.importDOM?.() ?? {};
  return Object.fromEntries(
    STYLED_TAGS.map((tag) => [
      tag,
      (el: HTMLElement) => {
        const conv = base[tag]?.(el) ?? null;
        const size = el.style.fontSize;
        if (!size || !conv) return conv;
        return {
          ...conv,
          conversion: (node: HTMLElement) => {
            const out = conv.conversion(node);
            if (!out) return out;
            const inner = out.forChild;
            return {
              ...out,
              forChild: (child, parent) => {
                const next = inner ? inner(child, parent) : child;
                if ($isTextNode(next)) next.setStyle(`font-size: ${size}`);
                return next;
              },
            };
          },
        };
      },
    ]),
  );
}

/** For pasted links: already absolute http(s), no doubled scheme. */
function isWebUrl(url: string) {
  return (
    /^https?:\/\//i.test(url) &&
    !/^https?:\/\/https?:/i.test(url) &&
    normalizeWebUrl(url) !== null
  );
}

/**
 * A typed or pasted address → an absolute http(s) URL, or null. Adds a
 * missing https://, drops a doubled scheme ("https://https://…", from
 * pasting after a typed prefix), and wants a dotted host.
 */
function normalizeWebUrl(input: string): string | null {
  let s = input.trim().replace(/^(?:https?:\/\/)+(?=https?:\/\/)/i, '');
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  try {
    const url = new URL(s);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (!url.hostname.includes('.')) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Loads stored HTML after mount: DOMParser doesn't exist during SSR. */
function InitialHtmlPlugin({ html }: { html: string }) {
  const [editor] = useLexicalComposerContext();
  useEffect(() => {
    if (!html) return;
    editor.update(
      () => {
        const dom = new DOMParser().parseFromString(html, 'text/html');
        const root = $getRoot();
        root.clear();
        // The root only takes block nodes: wrap stray inline ones.
        let paragraph: ReturnType<typeof $createParagraphNode> | null = null;
        for (const node of $generateNodesFromDOM(editor, dom)) {
          if (
            ($isElementNode(node) || $isDecoratorNode(node)) &&
            !node.isInline()
          ) {
            paragraph = null;
            root.append(node);
          } else {
            if (!paragraph) root.append((paragraph = $createParagraphNode()));
            paragraph.append(node);
          }
        }
      },
      { tag: 'history-merge' },
    );
  }, [editor, html]);
  return null;
}

type Active = {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  link: boolean;
  list: 'bullet' | 'number' | null;
  /** px as a string; '' when the selection mixes sizes. */
  fontSize: string;
};

const INACTIVE: Active = {
  bold: false,
  italic: false,
  underline: false,
  link: false,
  list: null,
  fontSize: String(DEFAULT_FONT_SIZE),
};

function readActive(): Active {
  const sel = $getSelection();
  if (!$isRangeSelection(sel)) return INACTIVE;
  const node = sel.anchor.getNode();
  const list = $findMatchingParent(node, $isListNode);
  const size = $getSelectionStyleValueForProperty(
    sel,
    'font-size',
    `${DEFAULT_FONT_SIZE}px`,
  );
  return {
    bold: sel.hasFormat('bold'),
    italic: sel.hasFormat('italic'),
    underline: sel.hasFormat('underline'),
    link: $findMatchingParent(node, $isLinkNode) !== null,
    list: $isListNode(list)
      ? list.getListType() === 'number'
        ? 'number'
        : 'bullet'
      : null,
    fontSize: size.replace(/px$/, ''),
  };
}

/** The image the selection is on (a node selection), if any. */
type SelectedImage = { key: string } & FileImageProps;

function readSelectedImage(): SelectedImage | null | undefined {
  const sel = $getSelection();
  if ($isNodeSelection(sel)) {
    const [node] = sel.getNodes();
    if ($isFileImageNode(node)) {
      return { key: node.getKey(), ...node.props() };
    }
    return null;
  }
  // Text selection: no image. No selection (focus left the editor, e.g. to
  // the image controls): undefined, keep what's shown.
  return $isRangeSelection(sel) ? null : undefined;
}

/** Opens the selected image's options dialog (after inserting one). */
const OPEN_IMAGE_OPTIONS_COMMAND = createCommand<void>(
  'OPEN_IMAGE_OPTIONS_COMMAND',
);

/**
 * Shown while an image is selected: its options dialog and Remove. Lives
 * under the text area, so it isn't mistaken for the formatting toolbar.
 */
function SelectedImageBar() {
  const [editor] = useLexicalComposerContext();
  const [image, setImage] = useState<SelectedImage | null>(null);
  const [dialog, setDialog] = useState(false);

  useEffect(
    () =>
      mergeRegister(
        editor.registerUpdateListener(({ editorState }) =>
          editorState.read(() => {
            const img = readSelectedImage();
            setImage((cur) => {
              if (img !== undefined) return img;
              // Keep showing it unless it was deleted.
              return cur && $getNodeByKey(cur.key) ? cur : null;
            });
          }),
        ),
        editor.registerCommand(
          OPEN_IMAGE_OPTIONS_COMMAND,
          () => {
            setDialog(true);
            return true;
          },
          COMMAND_PRIORITY_LOW,
        ),
      ),
    [editor],
  );

  function update(patch: ImageOptions) {
    if (!image) return;
    setImage({ ...image, ...patch });
    editor.update(() => {
      const node = $getNodeByKey(image.key);
      if ($isFileImageNode(node)) node.setProps(patch);
    });
  }

  function remove() {
    if (!image) return;
    editor.update(() => $getNodeByKey(image.key)?.remove());
    setImage(null);
    editor.focus();
  }

  return (
    <>
      {image && (
        <div
          role="group"
          aria-label="Selected image"
          className="flex flex-wrap items-center gap-2 rounded-md border border-input p-2"
        >
          <span className="text-sm text-muted-foreground">Image selected:</span>
          <Button
            type="button"
            variant="outline"
            onClick={() => setDialog(true)}
            className="md:h-9"
          >
            <Settings2 aria-hidden />
            Image options…
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={remove}
            className="md:h-9"
          >
            Remove image
          </Button>
        </div>
      )}
      <ImageOptionsDialog
        open={dialog && image !== null}
        onOpenChange={(open) => {
          setDialog(open);
          if (!open) editor.focus();
        }}
        image={image}
        onApply={update}
      />
    </>
  );
}

/** The link URL under the selection, if any. */
function readLinkUrl(editor: LexicalEditor): string {
  return editor.getEditorState().read(() => {
    const sel = $getSelection();
    if (!$isRangeSelection(sel)) return '';
    const link = $findMatchingParent(sel.anchor.getNode(), $isLinkNode);
    return $isLinkNode(link) ? link.getURL() : '';
  });
}

/**
 * Links `url`: the selected text, or (nothing selected) inserts `text` as
 * the link. Call inside editor.update.
 */
function $insertLink(url: string, text: string) {
  const sel = $getSelection();
  if (!$isRangeSelection(sel)) return;
  if (
    sel.isCollapsed() &&
    !$findMatchingParent(sel.anchor.getNode(), $isLinkNode)
  ) {
    const link = $createLinkNode(url);
    link.append($createTextNode(text));
    sel.insertNodes([link]);
  } else {
    $toggleLink(url);
  }
}

function Toolbar({
  editorId,
  content,
}: {
  editorId: string;
  content?: RichTextContentOptions;
}) {
  const [editor] = useLexicalComposerContext();
  const [active, setActive] = useState<Active>(INACTIVE);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');
  const [picker, setPicker] = useState<'image' | 'document' | null>(null);
  // Roving tabindex: one Tab stop for the toolbar, arrows move within it.
  const [focusIndex, setFocusIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const urlInput = useRef<HTMLInputElement>(null);
  // Where to insert or restyle once focus has left the editor (picker
  // dialog, size select).
  const savedSelection = useRef<BaseSelection | null>(null);
  const uid = useId();

  function openLink() {
    setLinkUrl(readLinkUrl(editor));
    setLinkError('');
    setLinkOpen(true);
  }

  useEffect(
    () =>
      mergeRegister(
        editor.registerUpdateListener(({ editorState }) =>
          editorState.read(() => {
            setActive(readActive());
          }),
        ),
        // Ctrl/Cmd+K opens the link row, like most editors.
        editor.registerCommand(
          KEY_MODIFIER_COMMAND,
          (e) => {
            if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey)) {
              return false;
            }
            e.preventDefault();
            openLink();
            return true;
          },
          COMMAND_PRIORITY_LOW,
        ),
      ),
    // openLink only reads the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor],
  );

  useEffect(() => {
    if (linkOpen) urlInput.current?.select();
  }, [linkOpen]);

  function closeLink() {
    setLinkOpen(false);
    editor.focus();
  }

  function applyLink() {
    const url = normalizeWebUrl(linkUrl);
    if (!url) {
      setLinkError('Enter a web address, e.g. https://facebook.com/yourpage');
      urlInput.current?.focus();
      return;
    }
    editor.update(() => $insertLink(url, url));
    closeLink();
  }

  function removeLink() {
    editor.update(() => $toggleLink(null));
    closeLink();
  }

  function saveSelection() {
    savedSelection.current = editor
      .getEditorState()
      .read(() => $getSelection()?.clone() ?? null);
  }

  /** Puts the saved selection back (or the end of the text) inside an update. */
  function $restoreSelection() {
    const saved = savedSelection.current;
    if (saved) $setSelection(saved.clone());
    else $getRoot().selectEnd();
  }

  function setFontSize(px: string) {
    editor.update(() => {
      $restoreSelection();
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      $patchStyleText(sel, {
        'font-size': px === String(DEFAULT_FONT_SIZE) ? null : `${px}px`,
      });
    });
    editor.focus();
  }

  function openPicker(kind: 'image' | 'document') {
    saveSelection();
    setPicker(kind);
  }

  function insertFile(file: EditorFile) {
    if (file.kind === 'image') {
      editor.update(() => {
        $restoreSelection();
        const node = $createFileImageNode({
          fileId: file.id,
          src: file.url,
          // The friendly name is a start; the options dialog asks for better.
          alt: file.name,
          align: 'center',
          size: 'm',
          wrap: false,
        });
        $insertNodes([node]);
        // Always somewhere to keep typing below it.
        if (!node.getNextSibling()) node.insertAfter($createParagraphNode());
        const sel = $createNodeSelection();
        sel.add(node.getKey());
        $setSelection(sel);
      });
      // Straight into its options, once the picker has closed.
      setTimeout(
        () => editor.dispatchCommand(OPEN_IMAGE_OPTIONS_COMMAND, undefined),
        0,
      );
    } else {
      editor.update(() => {
        $restoreSelection();
        $insertLink(file.url, file.name);
      });
      editor.focus();
    }
  }

  const tools = [
    {
      label: 'Bold',
      icon: Bold,
      pressed: active.bold,
      run: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'bold'),
    },
    {
      label: 'Italic',
      icon: Italic,
      pressed: active.italic,
      run: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'italic'),
    },
    content && {
      label: 'Underline',
      icon: Underline,
      pressed: active.underline,
      run: () => editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'underline'),
    },
    {
      label: 'Link',
      icon: LinkIcon,
      pressed: active.link,
      run: () => (linkOpen ? closeLink() : openLink()),
    },
    {
      label: 'Bulleted list',
      icon: List,
      pressed: active.list === 'bullet',
      run: () =>
        active.list === 'bullet'
          ? editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
          : editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined),
    },
    content && {
      label: 'Numbered list',
      icon: ListOrdered,
      pressed: active.list === 'number',
      run: () =>
        active.list === 'number'
          ? editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
          : editor.dispatchCommand(INSERT_ORDERED_LIST_COMMAND, undefined),
    },
    content && {
      label: 'Horizontal line',
      icon: Minus,
      pressed: undefined,
      run: () =>
        editor.dispatchCommand(INSERT_HORIZONTAL_RULE_COMMAND, undefined),
    },
    content && {
      label: 'Image from Files',
      icon: ImageIcon,
      pressed: undefined,
      run: () => openPicker('image'),
    },
    content && {
      label: 'Link to a PDF in Files',
      icon: FileText,
      pressed: undefined,
      run: () => openPicker('document'),
    },
  ].filter((t) => !!t);

  function onToolbarKey(e: React.KeyboardEvent) {
    const last = tools.length - 1;
    const next =
      e.key === 'ArrowRight'
        ? focusIndex === last
          ? 0
          : focusIndex + 1
        : e.key === 'ArrowLeft'
          ? focusIndex === 0
            ? last
            : focusIndex - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    setFocusIndex(next);
    buttons.current[next]?.focus();
  }

  const urlId = `${editorId}-link-url`;
  const sizeId = `${uid}-size`;
  const libraryFull = content
    ? content.files.length >= content.limits.maxFiles
      ? `This location has ${content.limits.maxFiles} files, the limit. Delete one in Files to upload another.`
      : null
    : null;
  // Pressed = inverted, so it doesn't rely on color alone.
  const pressedClass =
    'aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground/90';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {content && (
          <div className="flex items-center gap-2">
            <Label htmlFor={sizeId} className="text-sm">
              Text size
            </Label>
            <select
              id={sizeId}
              value={active.fontSize}
              onMouseDown={saveSelection}
              onFocus={saveSelection}
              onChange={(e) => setFontSize(e.target.value)}
              className={cn(fieldClass, 'h-11 w-auto py-0 md:h-9')}
            >
              {/* Mixed sizes selected: shown, not pickable. */}
              <option value="" disabled hidden>
                Mixed
              </option>
              {CONTENT_FONT_SIZES.map((px) => (
                <option key={px} value={String(px)}>
                  {FONT_SIZE_LABELS[px]}
                </option>
              ))}
            </select>
          </div>
        )}
        <div
          role="toolbar"
          aria-label="Formatting"
          aria-controls={editorId}
          onKeyDown={onToolbarKey}
          className="flex flex-wrap gap-1"
        >
          {tools.map(({ label, icon: Icon, pressed, run }, i) => (
            <Button
              key={label}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              variant="outline"
              size="icon"
              aria-label={label}
              title={label}
              aria-pressed={pressed}
              tabIndex={i === focusIndex ? 0 : -1}
              onFocus={() => setFocusIndex(i)}
              // Keep the editor's selection when clicking with a mouse.
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
              className={cn('md:h-9 md:w-9', pressedClass)}
            >
              <Icon aria-hidden />
            </Button>
          ))}
        </div>
      </div>

      {linkOpen && (
        <div
          className="flex flex-col gap-1 rounded-md border border-input p-2"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              closeLink();
            } else if (e.key === 'Enter') {
              // Don't submit the surrounding form.
              e.preventDefault();
              applyLink();
            }
          }}
        >
          <Label htmlFor={urlId}>Link address</Label>
          <Input
            ref={urlInput}
            id={urlId}
            type="url"
            inputMode="url"
            placeholder="https://facebook.com/yourpage"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            aria-invalid={linkError ? true : undefined}
            aria-describedby={linkError ? `${urlId}-error` : undefined}
          />
          <FieldError id={`${urlId}-error`}>{linkError}</FieldError>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={applyLink}>
              Apply
            </Button>
            {active.link && (
              <Button type="button" variant="outline" onClick={removeLink}>
                Remove link
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={closeLink}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {content && (
        <FilePickerDialog
          open={picker !== null}
          onOpenChange={(open) => {
            if (!open) setPicker(null);
          }}
          locationId={content.locationId}
          kind={picker ?? 'image'}
          files={content.files.filter((f) => f.kind === (picker ?? 'image'))}
          maxUploadBytes={content.limits.maxUploadBytes}
          uploadBlocked={libraryFull}
          title={picker === 'document' ? 'Link to a PDF' : 'Add an image'}
          description={
            picker === 'document'
              ? 'Pick a PDF from Files, or upload one. Visitors open it from the link. Selected text becomes the link; otherwise the file’s name is used.'
              : 'Pick an image from Files, or upload one. New uploads are added to Files.'
          }
          confirmLabel={picker === 'document' ? 'Insert link' : 'Insert image'}
          onPick={async (f) => {
            insertFile(f);
            return null;
          }}
          onUploaded={insertFile}
        />
      )}
    </>
  );
}
