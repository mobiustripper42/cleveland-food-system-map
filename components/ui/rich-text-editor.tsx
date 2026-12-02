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
import { LinkPlugin } from '@lexical/react/LexicalLinkPlugin';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { $findMatchingParent, mergeRegister } from '@lexical/utils';
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  COMMAND_PRIORITY_LOW,
  FORMAT_TEXT_COMMAND,
  KEY_MODIFIER_COMMAND,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { Bold, Italic, Link as LinkIcon, List } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FieldError } from '@/components/ui/field-error';
import { fieldClass, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/**
 * Lexical rich-text field for a plain <form>: the HTML rides along in a
 * hidden input named `name`. Output is whatever Lexical exports — always
 * sanitize it on the server (lib/rich-text.ts) before storing or rendering.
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
}: {
  id: string;
  name: string;
  defaultValue?: string | null;
  labelledBy: string;
  describedBy?: string;
  invalid?: boolean;
  /** Fires on user edits only (not on the initial load). */
  onChange?: () => void;
}) {
  const [html, setHtml] = useState(defaultValue ?? '');

  return (
    <LexicalComposer
      initialConfig={{
        namespace: id,
        // No theme classes: they'd only be stripped by the sanitizer.
        theme: {},
        nodes: [LinkNode, AutoLinkNode, ListNode, ListItemNode],
        onError: (error) => {
          throw error;
        },
      }}
    >
      <div className="flex flex-col gap-2">
        <Toolbar editorId={id} />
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
                'rich-text min-h-28 [overflow-wrap:anywhere]',
              )}
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
      </div>
      <input type="hidden" name={name} value={html} />
      <HistoryPlugin />
      <ListPlugin />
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
          if ($isElementNode(node) && !node.isInline()) {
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

type Active = { bold: boolean; italic: boolean; link: boolean; list: boolean };

function readActive(): Active {
  const sel = $getSelection();
  if (!$isRangeSelection(sel)) {
    return { bold: false, italic: false, link: false, list: false };
  }
  const node = sel.anchor.getNode();
  const within = (test: (n: LexicalNode) => boolean) =>
    $findMatchingParent(node, test) !== null;
  return {
    bold: sel.hasFormat('bold'),
    italic: sel.hasFormat('italic'),
    link: within($isLinkNode),
    list: within($isListNode),
  };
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

function Toolbar({ editorId }: { editorId: string }) {
  const [editor] = useLexicalComposerContext();
  const [active, setActive] = useState<Active>({
    bold: false,
    italic: false,
    link: false,
    list: false,
  });
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState('');
  // Roving tabindex: one Tab stop for the toolbar, arrows move within it.
  const [focusIndex, setFocusIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const urlInput = useRef<HTMLInputElement>(null);

  function openLink() {
    setLinkUrl(readLinkUrl(editor));
    setLinkError('');
    setLinkOpen(true);
  }

  useEffect(
    () =>
      mergeRegister(
        editor.registerUpdateListener(({ editorState }) =>
          editorState.read(() => setActive(readActive())),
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
    editor.update(() => {
      const sel = $getSelection();
      if (!$isRangeSelection(sel)) return;
      if (
        sel.isCollapsed() &&
        !$findMatchingParent(sel.anchor.getNode(), $isLinkNode)
      ) {
        // Nothing selected: insert the URL itself as the link text.
        const link = $createLinkNode(url);
        link.append($createTextNode(url));
        sel.insertNodes([link]);
      } else {
        $toggleLink(url);
      }
    });
    closeLink();
  }

  function removeLink() {
    editor.update(() => $toggleLink(null));
    closeLink();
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
    {
      label: 'Link',
      icon: LinkIcon,
      pressed: active.link,
      run: () => (linkOpen ? closeLink() : openLink()),
    },
    {
      label: 'Bulleted list',
      icon: List,
      pressed: active.list,
      run: () =>
        editor.dispatchCommand(
          active.list ? REMOVE_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND,
          undefined,
        ),
    },
  ];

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

  return (
    <>
      <div
        role="toolbar"
        aria-label="Formatting"
        aria-controls={editorId}
        onKeyDown={onToolbarKey}
        className="flex gap-1"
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
            aria-pressed={pressed}
            tabIndex={i === focusIndex ? 0 : -1}
            onFocus={() => setFocusIndex(i)}
            // Keep the editor's selection when clicking with a mouse.
            onMouseDown={(e) => e.preventDefault()}
            onClick={run}
            // Pressed = inverted, so it doesn't rely on color alone.
            className="md:h-9 md:w-9 aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground/90"
          >
            <Icon aria-hidden />
          </Button>
        ))}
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
    </>
  );
}
