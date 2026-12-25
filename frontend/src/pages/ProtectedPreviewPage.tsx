import { useEffect, useState } from 'react';
import { getFileInlineUrl, previewFile } from '../api/applications';
import { ProtectedDocumentViewer } from '../components/ProtectedDocumentViewer';
import { UserInfo } from '../types/domain';

const siriusLogo = new URL('../assets/sirius-logo.svg', import.meta.url).href;

export function ProtectedPreviewPage({
  appId,
  fileId,
  user,
}: {
  appId: number;
  fileId: number;
  user: UserInfo;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(16);
  const [data, setData] = useState<{
    filename: string;
    extracted_text: string;
    inline_url: string | null;
    protected: boolean;
    watermark: string;
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    previewFile(appId, fileId)
      .then((res) => {
        const isExpertManuscript =
          (user.role === 'expert' || user.role === 'chair') &&
          (res.file_kind === 'material' || res.file_kind === 'abstract_ru');
        const isProtected = Boolean(res.protected || isExpertManuscript);
        setData({
          filename: res.original_filename,
          extracted_text: res.extracted_text,
          inline_url: !isProtected && res.inline_url ? getFileInlineUrl(appId, fileId) : null,
          protected: isProtected,
          watermark: res.watermark || `${user.full_name} · ${user.login}`,
        });
        document.title = `${res.original_filename} — Просмотр | Экспертиза-Сириус`;
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить документ');
      })
      .finally(() => setLoading(false));
  }, [appId, fileId, user.full_name, user.login, user.role]);

  const handleClose = () => {
    window.close();
    // Если вкладка открыта напрямую и браузер запрещает window.close(), вернемся в приложение
    window.setTimeout(() => {
      if (!window.closed) {
        window.location.href = '/';
      }
    }, 150);
  };

  return (
    <div className="preview-page">
      <header className="preview-page__topbar">
        <div className="preview-page__left">
          <img src={siriusLogo} alt="Университет «Сириус»" className="preview-page__logo" />
          <div className="preview-page__meta">
            <strong className="preview-page__title">
              {data?.filename || `Документ #${fileId}`}
            </strong>
            <span className="muted-sm">
              Заявка #{appId}
              {data?.protected ? ' · Защищенный режим (копирование, печать и скачивание отключены)' : ''}
            </span>
          </div>
        </div>

        <div className="preview-page__controls">
          {(!data || !data.inline_url) && (
            <div className="zoom-controls" aria-label="Размер шрифта">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setFontSize((s) => Math.max(12, s - 2))}
              >
                A−
              </button>
              <span className="zoom-controls__val">{fontSize}px</span>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setFontSize((s) => Math.min(26, s + 2))}
              >
                A+
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleClose}
          >
            Закрыть вкладку
          </button>
        </div>
      </header>

      <main className="preview-page__main">
        {loading && <div className="app-state">Загрузка документа для просмотра…</div>}
        {error && <div className="alert alert--error">{error}</div>}
        {data && !loading && (
          data.protected ? (
            <div className="preview-page__paper">
              <ProtectedDocumentViewer
                text={data.extracted_text}
                watermarkText={data.watermark}
                fontSize={fontSize}
                fullHeight
              />
            </div>
          ) : data.inline_url ? (
            <iframe
              title={data.filename}
              src={data.inline_url}
              className="preview-page__iframe"
            />
          ) : (
            <div className="preview-page__paper">
              <pre className="preview-page__text" style={{ fontSize: `${fontSize}px` }}>
                {data.extracted_text || 'Текстовое содержимое не извлечено.'}
              </pre>
            </div>
          )
        )}
      </main>
    </div>
  );
}
