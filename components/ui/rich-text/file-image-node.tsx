'use client';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection';
import { mergeRegister } from '@lexical/utils';
import {
  $applyNodeReplacement,
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  DecoratorNode,
  type DOMConversionMap,
  type DOMExportOutput,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  type LexicalNode,
  type NodeKey,
  type SerializedLexicalNode,
  type Spread,
} from 'lexical';
import { type JSX, useEffect } from 'react';
import { cn } from '@/lib/utils';

export const IMAGE_ALIGNS = ['left', 'center', 'right'] as const;
export const IMAGE_SIZES = ['s', 'm', 'l', 'full'] as const;
export type ImageAlign = (typeof IMAGE_ALIGNS)[number];
export type ImageSize = (typeof IMAGE_SIZES)[number];

export const IMAGE_ALIGN_LABELS: Record<ImageAlign, string> = {
  left: 'Left',
  center: 'Center',
  right: 'Right',
};
export const IMAGE_SIZE_LABELS: Record<ImageSize, string> = {
  s: 'Small',
  m: 'Medium',
  l: 'Large',
  full: 'Full width',
};

export type FileImageProps = {
  fileId: string;
  src: string;
  alt: string;
  align: ImageAlign;
  size: ImageSize;
  /** Text flows beside a left/right image (floated). Ignored for center/full. */
  wrap: boolean;
};

type SerializedFileImageNode = Spread<FileImageProps, SerializedLexicalNode>;

const isAlign = (v: string): v is ImageAlign =>
  (IMAGE_ALIGNS as readonly string[]).includes(v);
const isSize = (v: string): v is ImageSize =>
  (IMAGE_SIZES as readonly string[]).includes(v);

/** Whether `wrap` means anything for this position and size. */
export const canWrap = (align: ImageAlign, size: ImageSize) =>
  align !== 'center' && size !== 'full';

/**
 * `img-align-*` / `img-size-*` / `img-wrap` (styled by .rich-content in
 * globals.css; allowlisted in lib/rich-text.ts).
 */
export const imageClasses = (
  align: ImageAlign,
  size: ImageSize,
  wrap: boolean,
) =>
  `img-align-${align} img-size-${size}${wrap && canWrap(align, size) ? ' img-wrap' : ''}`;

/**
 * An image from the location's file library, referenced by id. Exports
 * `<img data-file-id alt class>` — the server drops `src` on save and fills it
 * in from the library on render (lib/rich-text.ts sanitizeContent), so `src`
 * here is for display while editing only.
 */
export class FileImageNode extends DecoratorNode<JSX.Element> {
  __fileId: string;
  __src: string;
  __alt: string;
  __align: ImageAlign;
  __size: ImageSize;
  __wrap: boolean;

  static getType() {
    return 'file-image';
  }

  static clone(node: FileImageNode) {
    return new FileImageNode(node.props(), node.__key);
  }

  constructor(props: FileImageProps, key?: NodeKey) {
    super(key);
    this.__fileId = props.fileId;
    this.__src = props.src;
    this.__alt = props.alt;
    this.__align = props.align;
    this.__size = props.size;
    this.__wrap = props.wrap;
  }

  props(): FileImageProps {
    const self = this.getLatest();
    return {
      fileId: self.__fileId,
      src: self.__src,
      alt: self.__alt,
      align: self.__align,
      size: self.__size,
      wrap: self.__wrap,
    };
  }

  static importJSON(json: SerializedFileImageNode) {
    return $createFileImageNode({ ...json, wrap: Boolean(json.wrap) });
  }

  exportJSON(): SerializedFileImageNode {
    return { ...super.exportJSON(), ...this.props() };
  }

  static importDOM(): DOMConversionMap | null {
    return {
      img: (el: HTMLElement) =>
        el.hasAttribute('data-file-id')
          ? {
              priority: 1,
              conversion: (img) => {
                const cls = img.className;
                const align = /img-align-(\w+)/.exec(cls)?.[1] ?? '';
                const size = /img-size-(\w+)/.exec(cls)?.[1] ?? '';
                return {
                  node: $createFileImageNode({
                    fileId: img.getAttribute('data-file-id')!,
                    src: img.getAttribute('src') ?? '',
                    alt: img.getAttribute('alt') ?? '',
                    align: isAlign(align) ? align : 'center',
                    size: isSize(size) ? size : 'm',
                    wrap: img.classList.contains('img-wrap'),
                  }),
                };
              },
            }
          : null,
    };
  }

  exportDOM(): DOMExportOutput {
    const { fileId, alt, align, size, wrap } = this.props();
    const img = document.createElement('img');
    img.setAttribute('data-file-id', fileId);
    img.setAttribute('alt', alt);
    img.className = imageClasses(align, size, wrap);
    return { element: img };
  }

  /**
   * In the editor an image is a plain, full-width placeholder card — never
   * floated: a floated non-editable block breaks typing beside it. The real
   * layout shows in the Preview tab (rendered by the server, as published).
   */
  createDOM() {
    const div = document.createElement('div');
    div.contentEditable = 'false';
    div.className = 'my-2';
    return div;
  }

  updateDOM() {
    return false;
  }

  isInline(): false {
    return false;
  }

  getTextContent() {
    return '';
  }

  setProps(patch: Partial<Omit<FileImageProps, 'fileId' | 'src'>>) {
    const self = this.getWritable();
    if (patch.alt !== undefined) self.__alt = patch.alt;
    if (patch.align !== undefined) self.__align = patch.align;
    if (patch.size !== undefined) self.__size = patch.size;
    if (patch.wrap !== undefined) self.__wrap = patch.wrap;
    return self;
  }

  decorate(): JSX.Element {
    return <FileImage nodeKey={this.getKey()} {...this.props()} />;
  }
}

export function $createFileImageNode(props: FileImageProps) {
  return $applyNodeReplacement(new FileImageNode(props));
}

export function $isFileImageNode(
  node: LexicalNode | null | undefined,
): node is FileImageNode {
  return node instanceof FileImageNode;
}

/**
 * The placeholder card: thumbnail + description + layout summary. Click
 * selects (outlined); Delete/Backspace removes while selected.
 */
function FileImage({
  nodeKey,
  src,
  alt,
  align,
  size,
  wrap,
}: { nodeKey: NodeKey } & FileImageProps) {
  const [editor] = useLexicalComposerContext();
  const [selected, setSelected, clearSelected] =
    useLexicalNodeSelection(nodeKey);

  useEffect(() => {
    const remove = (e: KeyboardEvent | null) => {
      const sel = $getSelection();
      if (!$isNodeSelection(sel) || !sel.has(nodeKey)) return false;
      e?.preventDefault();
      $getNodeByKey(nodeKey)?.remove();
      return true;
    };
    return mergeRegister(
      editor.registerCommand(
        CLICK_COMMAND,
        (e) => {
          const hit = (e.target as HTMLElement | null)?.closest(
            '[data-file-image]',
          );
          if (hit?.getAttribute('data-file-image') !== nodeKey) return false;
          if (!e.shiftKey) clearSelected();
          setSelected(true);
          return true;
        },
        COMMAND_PRIORITY_LOW,
      ),
      editor.registerCommand(KEY_DELETE_COMMAND, remove, COMMAND_PRIORITY_LOW),
      editor.registerCommand(
        KEY_BACKSPACE_COMMAND,
        remove,
        COMMAND_PRIORITY_LOW,
      ),
    );
  }, [editor, nodeKey, setSelected, clearSelected]);

  const layout = [
    IMAGE_ALIGN_LABELS[align],
    IMAGE_SIZE_LABELS[size],
    wrap && canWrap(align, size) ? 'text wraps' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      data-file-image={nodeKey}
      className={cn(
        'flex cursor-pointer select-none items-center gap-3 rounded-md border border-border bg-muted/50 p-2',
        // Selected: a thick ring plus offset, not color alone.
        selected && 'outline outline-4 outline-offset-2 outline-foreground',
      )}
    >
      <img
        src={src}
        alt=""
        draggable={false}
        className="size-12 shrink-0 rounded-sm object-cover"
      />
      <span className="min-w-0 text-sm leading-snug">
        <span className="font-medium">Image:</span>{' '}
        {alt.trim() || (
          <span className="italic text-muted-foreground">no description</span>
        )}
        <br />
        <span className="text-muted-foreground">{layout}</span>
      </span>
    </div>
  );
}
