// Editor tipo Notion (BlockNote, MPL-2.0, sobre Tiptap/ProseMirror) con el estilo shadcn de la app.
// Entra y sale Markdown: el Markdown sigue siendo la fuente del índice RAG. Se carga en su propio chunk.
import { useEffect, useRef, useState } from 'react';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/shadcn';
import { es } from '@blocknote/core/locales';
import '@blocknote/shadcn/style.css';
import { cn } from '@/lib/utils';

/** Sigue la clase `dark` del documento (la app usa los tokens de shadcn en claro y oscuro). */
function useTema() {
  const leer = () => (document.documentElement.classList.contains('dark') ? 'dark' : 'light') as 'dark' | 'light';
  const [tema, setTema] = useState(leer);
  useEffect(() => {
    const o = new MutationObserver(() => setTema(leer()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => o.disconnect();
  }, []);
  return tema;
}

export default function EditorMarkdown({ markdown, alCambiar, editable = true, className, etiqueta }: {
  /** Markdown inicial. Cambiar de documento = cambiar la `key` del componente. */
  markdown: string;
  alCambiar?: (markdown: string) => void;
  editable?: boolean;
  className?: string;
  etiqueta?: string;
}) {
  const editor = useCreateBlockNote({ dictionary: es, tables: { splitCells: false, cellBackgroundColor: false, cellTextColor: false, headers: true } });
  const tema = useTema();
  const cargando = useRef(true);

  // Markdown → bloques una sola vez (sin disparar el autoguardado).
  useEffect(() => {
    cargando.current = true;
    editor.replaceBlocks(editor.document, editor.tryParseMarkdownToBlocks(markdown || ''));
    queueMicrotask(() => { cargando.current = false; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  return (
    <div className={cn('editor-kb', className)} aria-label={etiqueta}>
      <BlockNoteView editor={editor} editable={editable} theme={tema}
        onChange={() => { if (!cargando.current && alCambiar) alCambiar(editor.blocksToMarkdownLossy(editor.document)); }} />
    </div>
  );
}
