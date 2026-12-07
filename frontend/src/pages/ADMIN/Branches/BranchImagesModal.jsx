import { useEffect, useRef, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import ConfirmModal from '../../../components/ConfirmModal';
import { branchService } from '../../../services/admin/branchService';
import '../Products/productImages.css';

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function BranchImagesModal({ branch, onClose, onImagesUpdated }) {
  const [images, setImages] = useState([]);
  const [queuedFiles, setQueuedFiles] = useState([]);
  const [isDropActive, setIsDropActive] = useState(false);
  const [caption, setCaption] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);

  const [dragId, setDragId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const queueRef = useRef([]);

  useEffect(() => {
    queueRef.current = queuedFiles;
  }, [queuedFiles]);

  useEffect(() => {
    return () => {
      queueRef.current.forEach((q) => URL.revokeObjectURL(q.previewUrl));
    };
  }, []);

  useEffect(() => {
    if (!branch) return;
    queueRef.current.forEach((q) => URL.revokeObjectURL(q.previewUrl));
    setQueuedFiles([]);
    setImages(branch.images || []);
    setCaption('');
    setIsPrimary(false);
    setError('');
    setNotice('');
    setPreviewItem(null);
    setDeleteTarget(null);
  }, [branch]);

  const addFilesToQueue = (fileList) => {
    const valid = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (valid.length === 0) return;

    const next = valid.map((file) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      name: file.name || 'Foto de sucursal',
      sizeLabel: formatBytes(file.size),
    }));

    setQueuedFiles((prev) => [...prev, ...next]);
    setError('');
    setNotice('');
  };

  const removeQueuedFile = (id) => {
    setQueuedFiles((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.id !== id);
    });
  };

  const clearQueue = () => {
    queuedFiles.forEach((q) => URL.revokeObjectURL(q.previewUrl));
    setQueuedFiles([]);
  };

  const syncUpdatedImages = (nextImages) => {
    setImages(nextImages);
    if (branch && onImagesUpdated) {
      onImagesUpdated(branch.id, nextImages);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!branch || queuedFiles.length === 0 || saving) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const formData = new FormData();
      queuedFiles.forEach((q) => formData.append('images[]', q.file));
      if (caption.trim()) formData.append('caption', caption.trim());
      formData.append('is_primary', isPrimary ? '1' : '0');

      const res = await branchService.uploadImages(branch.id, formData);
      syncUpdatedImages(res.data || []);
      clearQueue();
      setCaption('');
      setIsPrimary(false);
      setNotice('Fotografía(s) de sucursal subida(s) correctamente.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const applyReorder = async (orderedIds) => {
    if (!branch || orderedIds.length === 0 || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await branchService.reorderImages(branch.id, orderedIds);
      syncUpdatedImages(res.data || []);
      setNotice('Orden actualizado. La primera foto (#1) es ahora la portada de la sucursal.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDropCard = (e, targetId) => {
    e.preventDefault();
    const sourceId = dragId;
    setDragId(null);
    setDragOverId(null);
    if (!sourceId || sourceId === targetId) return;

    const ids = images.map((img) => img.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    const reordered = [...ids];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    applyReorder(reordered);
  };

  const handleMoveStep = (index, delta) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= images.length) return;
    const ids = images.map((img) => img.id);
    const reordered = [...ids];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIndex, 0, moved);
    applyReorder(reordered);
  };

  const handleSetPrimary = async (imageId) => {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await branchService.setPrimaryImage(imageId);
      syncUpdatedImages(res.data || []);
      setNotice('Portada de la sucursal actualizada.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await branchService.deleteImage(deleteTarget.id);
      syncUpdatedImages(res.data || []);
      setDeleteTarget(null);
      setNotice('Imagen eliminada correctamente.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <BaseModal
        isOpen={!!branch}
        onClose={onClose}
        eyebrow={branch?.code}
        title={`Galería Fotográfica — ${branch?.name || ''}`}
        size="xl"
        footer={
          <button type="button" className="admin-btn" onClick={onClose}>
            Cerrar
          </button>
        }
      >
        <div className="pimg-root">
          <div className="pimg-context-banner">
            <span>
              Fotos de fachada, vitrina e interior · Ruta R2: <strong>branch/photos</strong>
            </span>
            <span className="pimg-count-pill">{images.length} foto(s) cargadas</span>
          </div>

          {error && <div className="admin-alert">{error}</div>}
          {notice && <div className="admin-badge">{notice}</div>}

          <form className="pimg-source-panel" onSubmit={handleUpload}>
            <div className="pimg-source-body">
              <div
                className={`pimg-dropzone ${isDropActive ? 'is-dragover' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isDropActive) setIsDropActive(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDropActive(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDropActive(false);
                  if (e.dataTransfer?.files?.length) addFilesToQueue(e.dataTransfer.files);
                }}
              >
                <div className="pimg-dropzone-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M12 16V4m0 0l-4 4m4-4l4 4" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" />
                  </svg>
                </div>
                <p className="pimg-dropzone-title">
                  Arrastra una o varias fotos de la sucursal aquí
                </p>
                <p className="pimg-dropzone-sub">
                  JPG, PNG o WEBP (hasta 8 MB por archivo). Puedes subir múltiples imágenes a la vez.
                </p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="pimg-hidden-input"
                  onChange={(e) => {
                    addFilesToQueue(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="pimg-hidden-input"
                  onChange={(e) => {
                    addFilesToQueue(e.target.files);
                    e.target.value = '';
                  }}
                />

                <div className="pimg-dropzone-actions">
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Seleccionar imágenes
                  </button>
                  <button
                    type="button"
                    className="admin-btn"
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    Tomar foto (Cámara)
                  </button>
                </div>
              </div>

              {queuedFiles.length > 0 && (
                <div className="pimg-queue-grid">
                  {queuedFiles.map((q) => (
                    <div key={q.id} className="pimg-queue-item">
                      <img
                        src={q.previewUrl}
                        alt={q.name}
                        className="pimg-queue-thumb"
                        onClick={() => setPreviewItem({ url: q.previewUrl, label: q.name })}
                      />
                      <button
                        type="button"
                        className="pimg-queue-remove"
                        aria-label="Quitar"
                        onClick={() => removeQueuedFile(q.id)}
                      >
                        ×
                      </button>
                      <div className="pimg-queue-meta">
                        <span className="pimg-queue-name" title={q.name}>
                          {q.name}
                        </span>
                        <span className="pimg-queue-size">{q.sizeLabel}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="pimg-upload-footer">
                <div className="admin-field pimg-upload-alt">
                  <label>Etiqueta / Descripción (opcional)</label>
                  <input
                    className="admin-input"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="Ej. Fachada principal, Vitrina, Interior..."
                  />
                </div>
                <div className="pimg-upload-submit">
                  <label className="admin-checkbox-row">
                    <input
                      type="checkbox"
                      checked={isPrimary}
                      onChange={(e) => setIsPrimary(e.target.checked)}
                    />
                    Poner como portada (#1)
                  </label>
                  <button
                    type="submit"
                    className="admin-btn admin-btn-primary"
                    disabled={saving || queuedFiles.length === 0}
                  >
                    {saving
                      ? 'Subiendo...'
                      : queuedFiles.length > 1
                      ? `Subir ${queuedFiles.length} fotos`
                      : 'Subir foto'}
                  </button>
                </div>
              </div>
            </div>
          </form>

          <section className="pimg-gallery-section">
            <div className="pimg-gallery-header">
              <h3 className="pimg-gallery-title">Fotos de la sucursal</h3>
              {images.length > 1 && (
                <span className="pimg-gallery-hint">
                  Arrastra las fotos o usa ← → para ordenar. La #1 es la portada principal.
                </span>
              )}
            </div>

            {images.length === 0 ? (
              <div className="pimg-empty-box">
                <strong>Esta sucursal aún no tiene fotografías</strong>
                Sube imágenes de la fachada, interior o vitrina para mostrarlas en la ficha.
              </div>
            ) : (
              <div className="pimg-gallery-grid">
                {images.map((img, idx) => {
                  const isFirst = idx === 0;
                  return (
                    <article
                      key={img.id}
                      draggable={!saving}
                      onDragStart={() => setDragId(img.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragId && dragId !== img.id) setDragOverId(img.id);
                      }}
                      onDrop={(e) => handleDropCard(e, img.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setDragOverId(null);
                      }}
                      className={`pimg-card ${isFirst ? 'is-primary' : ''} ${dragId === img.id ? 'is-dragging' : ''} ${dragOverId === img.id ? 'is-drag-over' : ''}`}
                    >
                      <div className="pimg-card-media">
                        <img
                          src={img.image_url}
                          alt={img.caption || branch?.name}
                          className="pimg-card-img"
                          onClick={() =>
                            setPreviewItem({
                              url: img.image_url,
                              label: img.caption || branch?.name || 'Sucursal',
                            })
                          }
                        />
                        <span className={`pimg-order-badge ${isFirst ? 'is-primary' : ''}`}>
                          {isFirst ? '#1 Portada' : `#${idx + 1}`}
                        </span>
                      </div>

                      <div className="pimg-card-body">
                        <span className="pimg-card-alt" title={img.caption || img.filename}>
                          {img.caption || img.filename}
                        </span>
                        <div className="pimg-card-actions">
                          <div className="pimg-move-group">
                            <button
                              type="button"
                              className="pimg-icon-btn"
                              disabled={saving || idx === 0}
                              onClick={() => handleMoveStep(idx, -1)}
                              title="Mover a la izquierda"
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              className="pimg-icon-btn"
                              disabled={saving || idx === images.length - 1}
                              onClick={() => handleMoveStep(idx, 1)}
                              title="Mover a la derecha"
                            >
                              →
                            </button>
                          </div>
                          <div className="pimg-move-group">
                            <button
                              type="button"
                              className={`pimg-icon-btn is-star ${isFirst ? 'is-active' : ''}`}
                              disabled={saving || isFirst}
                              onClick={() => handleSetPrimary(img.id)}
                              title="Marcar como portada"
                            >
                              ★
                            </button>
                            <button
                              type="button"
                              className="pimg-icon-btn is-danger"
                              disabled={saving}
                              onClick={() => setDeleteTarget(img)}
                              title="Eliminar"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </BaseModal>

      {previewItem && (
        <div
          className="pimg-lightbox"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewItem(null)}
        >
          <img
            src={previewItem.url}
            alt={previewItem.label}
            className="pimg-lightbox-img"
            onClick={(e) => e.stopPropagation()}
          />
          <div className="pimg-lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <span>{previewItem.label}</span>
            <button
              type="button"
              className="pimg-lightbox-close"
              onClick={() => setPreviewItem(null)}
            >
              Cerrar vista previa
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Eliminar fotografía"
        message="¿Seguro que deseas eliminar esta imagen de la galería de la sucursal?"
        confirmText="Eliminar"
        loading={saving}
      />
    </>
  );
}
