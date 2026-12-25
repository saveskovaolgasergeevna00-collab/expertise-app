import { useEffect, useMemo, useRef, useState } from 'react';

interface ProtectedDocumentViewerProps {
  text: string;
  watermarkText: string;
  fontSize?: number;
  fullHeight?: boolean;
}

const MAX_CANVAS_HEIGHT = 3600;

function wrapParagraph(
  ctx: CanvasRenderingContext2D,
  paragraph: string,
  maxWidth: number
): string[] {
  if (!paragraph.trim()) return [''];
  const words = paragraph.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      current = '';
    }

    // Длинные строки/URL без пробелов делим посимвольно
    if (ctx.measureText(word).width > maxWidth) {
      let chunk = '';
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width <= maxWidth) {
          chunk += ch;
        } else {
          if (chunk) lines.push(chunk);
          chunk = ch;
        }
      }
      current = chunk;
    } else {
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawWatermarkPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  label: string
) {
  ctx.save();
  ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
  ctx.fillStyle = 'rgba(29, 146, 165, 0.085)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const stepX = Math.max(300, ctx.measureText(label).width + 90);
  const stepY = 170;
  ctx.translate(width / 2, height / 2);
  ctx.rotate((-22 * Math.PI) / 180);

  const diag = Math.hypot(width, height);
  for (let y = -diag; y <= diag; y += stepY) {
    const rowOffset = ((Math.round(y / stepY) % 2) * stepX) / 2;
    for (let x = -diag; x <= diag; x += stepX) {
      ctx.fillText(label, x + rowOffset, y);
    }
  }
  ctx.restore();
}

export function ProtectedDocumentViewer({
  text,
  watermarkText,
  fontSize = 15,
  fullHeight = false,
}: ProtectedDocumentViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(760);

  const timestamp = useMemo(() => new Date().toLocaleString('ru-RU'), []);
  const fullWatermark = `${watermarkText} · ${timestamp}`;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const next = Math.max(280, Math.floor(el.clientWidth - 2));
      setContainerWidth(next);
    };

    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const blockShortcut = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'a', 's', 'p'].includes(key)) {
        const target = e.target as HTMLElement | null;
        const isEditable =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable);
        // Разрешаем Ctrl+C/A только внутри текстовых полей ввода (например, «Мотивированное мнение»)
        if (!isEditable || key === 'p' || key === 's') {
          e.preventDefault();
        }
      }
    };

    const blockCopy = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (!isEditable) {
        e.preventDefault();
      }
    };

    document.addEventListener('keydown', blockShortcut);
    document.addEventListener('copy', blockCopy);
    document.addEventListener('cut', blockCopy);
    return () => {
      document.removeEventListener('keydown', blockShortcut);
      document.removeEventListener('copy', blockCopy);
      document.removeEventListener('cut', blockCopy);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Очищаем старые canvas-страницы перед перерисовкой
    container.innerHTML = '';

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const padX = containerWidth < 500 ? 18 : 40;
    const padY = containerWidth < 500 ? 22 : 34;
    const lineHeight = Math.round(fontSize * 1.62);
    const maxTextWidth = Math.max(180, containerWidth - padX * 2);
    const fontSpec = `${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

    const measureCanvas = document.createElement('canvas');
    const measureCtx = measureCanvas.getContext('2d');
    if (!measureCtx) return;
    measureCtx.font = fontSpec;

    const sourceText = text && text.trim().length > 0
      ? text
      : 'Текстовое содержимое не извлечено из файла.';
    const rawLines = sourceText.replace(/\r\n/g, '\n').split('\n');
    const wrappedLines: string[] = [];
    for (const para of rawLines) {
      wrappedLines.push(...wrapParagraph(measureCtx, para, maxTextWidth));
    }

    const linesPerPage = Math.max(
      12,
      Math.floor((MAX_CANVAS_HEIGHT - padY * 2) / lineHeight)
    );

    const pages: string[][] = [];
    for (let i = 0; i < wrappedLines.length; i += linesPerPage) {
      pages.push(wrappedLines.slice(i, i + linesPerPage));
    }

    pages.forEach((pageLines) => {
      const logicalHeight = padY * 2 + pageLines.length * lineHeight;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(containerWidth * dpr);
      canvas.height = Math.floor(logicalHeight * dpr);
      canvas.style.width = `${containerWidth}px`;
      canvas.style.height = `${logicalHeight}px`;
      canvas.className = 'protected-viewer__canvas';
      canvas.setAttribute('aria-label', 'Защищенный предпросмотр материала');

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      // Фон страницы
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, containerWidth, logicalHeight);

      // Водяной знак наносится прямо на canvas
      drawWatermarkPattern(ctx, containerWidth, logicalHeight, fullWatermark);

      // Текст поверх водяного знака
      ctx.font = fontSpec;
      ctx.fillStyle = '#1a1d21';
      ctx.textBaseline = 'top';

      pageLines.forEach((line, idx) => {
        ctx.fillText(line, padX, padY + idx * lineHeight);
      });

      container.appendChild(canvas);
    });
  }, [text, containerWidth, fontSize, fullWatermark]);

  return (
    <div
      className={`protected-viewer${fullHeight ? ' protected-viewer--full' : ''}`}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      onCut={(e) => e.preventDefault()}
    >
      <div className="protected-viewer__pages" ref={containerRef} />
      <div className="protected-print-notice">
        Печать и копирование данного материала запрещены политикой КВЭК Университета «Сириус».
      </div>
    </div>
  );
}
