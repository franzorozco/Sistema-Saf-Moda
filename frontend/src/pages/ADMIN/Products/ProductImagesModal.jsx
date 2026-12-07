import { useEffect, useMemo, useRef, useState } from 'react';
import BaseModal from '../../../components/BaseModal';
import ConfirmModal from '../../../components/ConfirmModal';
import { productService } from '../../../services/admin/productService';
import './productImages.css';

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function ProductImagesModal({ product, attributes = [], onClose }) {
  const [images, setImages] = useState([]);
  const [variants, setVariants] = useState([]);
  const [loading, setLoading] = useState(false);

  // Jerarquía principal: 'product' (General) vs 'variants' (Atributo compartido o Variante individual)
  const [section, setSection] = useState('product');
  const [variantMode, setVariantMode] = useState('attribute'); // 'attribute' | 'variant'
  const [selectedAttributeId, setSelectedAttributeId] = useState('');
  const [selectedAttributeValueId, setSelectedAttributeValueId] = useState('');
  const [selectedVariantId, setSelectedVariantId] = useState('');

  // Panel de origen: 'upload' (archivos / drag & drop / cámara) vs 'library' (repositorio existente)
  const [sourceTab, setSourceTab] = useState('upload');
  const [queuedFiles, setQueuedFiles] = useState([]);
  const [isDropActive, setIsDropActive] = useState(false);
  const [altText, setAltText] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);

  // Repositorio de imágenes existentes (R2 / catálogo)
  const [repoItems, setRepoItems] = useState([]);
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoLoaded, setRepoLoaded] = useState(false);
  const [repoSearch, setRepoSearch] = useState('');
  const [repoFilter, setRepoFilter] = useState('all'); // 'all' | 'product' | 'others'
  const [selectedRepoKeys, setSelectedRepoKeys] = useState([]);

  // Drag & Drop de orden de galería
  const [dragKey, setDragKey] = useState(null);
  const [dragOverKey, setDragOverKey] = useState(null);

  // Previsualización Lightbox & Confirmación de borrado
  const [previewItem, setPreviewItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const queuedFilesRef = useRef([]);

  useEffect(() => {
    queuedFilesRef.current = queuedFiles;
  }, [queuedFiles]);

  // Limpiar URLs de previsualización al desmontar
  useEffect(() => {
    return () => {
      queuedFilesRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
  }, []);

  // Cargar imágenes y variantes al abrir el modal
  useEffect(() => {
    if (!product) return;

    queuedFilesRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setQueuedFiles([]);
    setSelectedRepoKeys([]);
    setRepoLoaded(false);
    setRepoItems([]);
    setRepoSearch('');
    setRepoFilter('all');
    setSection('product');
    setSourceTab('upload');
    setAltText(product.name || '');
    setIsPrimary(false);
    setError('');
    setNotice('');
    setPreviewItem(null);
    setDeleteTarget(null);
    setLoading(true);

    Promise.all([
      productService.getImages(product.id),
      productService.getVariants(product.id),
    ])
      .then(([imgRes, varRes]) => {
        const fetchedImages = imgRes.data || [];
        const fetchedVariants = varRes.data || [];
        setImages(fetchedImages);
        setVariants(fetchedVariants);
        setSelectedVariantId(fetchedVariants[0]?.id ? String(fetchedVariants[0].id) : '');
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [product]);

  // Construir los ejes de atributos realmente presentes en las variantes del producto
  const productAxes = useMemo(() => {
    const attrNameMap = new Map();
    attributes.forEach((a) => attrNameMap.set(String(a.id), a.name));

    const axesMap = new Map();

    variants.forEach((variant) => {
      const vavs = variant.variant_attribute_values || [];
      vavs.forEach((vav) => {
        const attrId = String(vav.attribute_id);
        const valId = String(vav.attribute_value_id);
        const attrName = vav.attribute?.name || attrNameMap.get(attrId) || `Atributo #${attrId}`;
        const valLabel = vav.attribute_value?.value || `#${valId}`;

        if (!axesMap.has(attrId)) {
          axesMap.set(attrId, {
            attributeId: attrId,
            name: attrName,
            valuesMap: new Map(),
          });
        }
        const axis = axesMap.get(attrId);
        if (!axis.valuesMap.has(valId)) {
          axis.valuesMap.set(valId, {
            valueId: valId,
            valueLabel: valLabel,
            variantIds: [],
            otherLabels: [],
          });
        }
        const entry = axis.valuesMap.get(valId);
        if (!entry.variantIds.includes(variant.id)) {
          entry.variantIds.push(variant.id);
          const others = vavs
            .filter((o) => String(o.attribute_id) !== attrId)
            .map((o) => o.attribute_value?.value)
            .filter(Boolean)
            .join('/');
          if (others) entry.otherLabels.push(others);
        }
      });
    });

    const axes = Array.from(axesMap.values()).map((axis) => ({
      attributeId: axis.attributeId,
      name: axis.name,
      values: Array.from(axis.valuesMap.values()),
    }));

    // Priorizar "Color" / "Tono" como primer eje por defecto
    axes.sort((a, b) => {
      const aIsColor = /color|tono/i.test(a.name) ? 0 : 1;
      const bIsColor = /color|tono/i.test(b.name) ? 0 : 1;
      return aIsColor - bIsColor;
    });

    return axes;
  }, [variants, attributes]);

  // Seleccionar automáticamente eje/valor por defecto cuando cargan las variantes
  useEffect(() => {
    if (productAxes.length === 0) {
      setSelectedAttributeId('');
      setSelectedAttributeValueId('');
      if (variants.length > 0) {
        setVariantMode('variant');
      }
      return;
    }

    const currentAxis =
      productAxes.find((a) => a.attributeId === selectedAttributeId) || productAxes[0];
    if (currentAxis.attributeId !== selectedAttributeId) {
      setSelectedAttributeId(currentAxis.attributeId);
    }
    const currentVal =
      currentAxis.values.find((v) => v.valueId === selectedAttributeValueId) ||
      currentAxis.values[0];
    if (currentVal && currentVal.valueId !== selectedAttributeValueId) {
      setSelectedAttributeValueId(currentVal.valueId);
    }
  }, [productAxes, variants.length, selectedAttributeId, selectedAttributeValueId]);

  // Cargar repositorio de imágenes bajo demanda al abrir la pestaña "Elegir del Repositorio"
  const loadRepository = async () => {
    if (!product) return;
    setRepoLoading(true);
    setError('');
    try {
      const res = await productService.getMediaLibrary({ product_id: product.id });
      setRepoItems(res.data || []);
      setRepoLoaded(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setRepoLoading(false);
    }
  };

  useEffect(() => {
    if (sourceTab === 'library' && !repoLoaded && product) {
      loadRepository();
    }
  }, [sourceTab, repoLoaded, product]);

  const activeScope = section === 'product' ? 'product' : variantMode;

  const currentAxis = useMemo(
    () => productAxes.find((a) => a.attributeId === selectedAttributeId) || null,
    [productAxes, selectedAttributeId]
  );

  const currentAttrValue = useMemo(
    () => currentAxis?.values.find((v) => v.valueId === selectedAttributeValueId) || null,
    [currentAxis, selectedAttributeValueId]
  );

  const currentVariant = useMemo(
    () => variants.find((v) => String(v.id) === String(selectedVariantId)) || null,
    [variants, selectedVariantId]
  );

  // Portadas e indicadores resumen
  const generalImages = useMemo(
    () =>
      images
        .filter((img) => !img.variant_id)
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || Number(b.is_primary) - Number(a.is_primary)),
    [images]
  );

  const variantImagesCount = useMemo(() => {
    const uniqueKeys = new Set(
      images.filter((img) => img.variant_id).map((img) => img.object_key || String(img.id))
    );
    return uniqueKeys.size;
  }, [images]);

  const firstVariantThumb = useMemo(() => {
    const found = images.find((img) => img.variant_id && img.is_primary) || images.find((img) => img.variant_id);
    return found?.image_url || '';
  }, [images]);

  // Helpers para obtener miniatura y conteo por valor de atributo o variante
  const getAttributeValueSummary = (variantIds) => {
    const idSet = new Set(variantIds);
    const matching = images
      .filter((img) => idSet.has(img.variant_id))
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || Number(b.is_primary) - Number(a.is_primary));
    const uniqueKeys = new Set(matching.map((img) => img.object_key || String(img.id)));
    return {
      count: uniqueKeys.size,
      thumb: matching[0]?.image_url || '',
    };
  };

  const getVariantSummary = (vId) => {
    const matching = images
      .filter((img) => img.variant_id === vId)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || Number(b.is_primary) - Number(a.is_primary));
    return {
      count: matching.length,
      thumb: matching[0]?.image_url || '',
    };
  };

  // Galería activa según alcance elegido (deduplicada por object_key en modo Atributo Compartido)
  const activeGallery = useMemo(() => {
    if (activeScope === 'product') {
      return generalImages.map((img) => ({
        key: img.object_key || String(img.id),
        representative: img,
        sharedCount: 1,
        totalTargetCount: 1,
      }));
    }

    if (activeScope === 'variant') {
      if (!selectedVariantId) return [];
      return images
        .filter((img) => String(img.variant_id) === String(selectedVariantId))
        .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || Number(b.is_primary) - Number(a.is_primary))
        .map((img) => ({
          key: img.object_key || String(img.id),
          representative: img,
          sharedCount: 1,
          totalTargetCount: 1,
        }));
    }

    // activeScope === 'attribute'
    if (!currentAttrValue || currentAttrValue.variantIds.length === 0) return [];
    const targetIds = new Set(currentAttrValue.variantIds);
    const grouped = new Map();

    images
      .filter((img) => targetIds.has(img.variant_id))
      .forEach((img) => {
        const key = img.object_key || String(img.id);
        if (!grouped.has(key)) {
          grouped.set(key, {
            key,
            representative: img,
            variantSet: new Set([img.variant_id]),
            minOrder: img.sort_order ?? 999,
            anyPrimary: !!img.is_primary,
          });
        } else {
          const g = grouped.get(key);
          g.variantSet.add(img.variant_id);
          const ord = img.sort_order ?? 999;
          if (ord < g.minOrder) {
            g.minOrder = ord;
            g.representative = img;
          }
          if (img.is_primary) {
            g.anyPrimary = true;
            g.representative = img;
          }
        }
      });

    return Array.from(grouped.values())
      .sort((a, b) => a.minOrder - b.minOrder || Number(b.anyPrimary) - Number(a.anyPrimary))
      .map((g) => ({
        key: g.key,
        representative: g.representative,
        sharedCount: g.variantSet.size,
        totalTargetCount: currentAttrValue.variantIds.length,
      }));
  }, [activeScope, generalImages, images, selectedVariantId, currentAttrValue]);

  // Filtro del repositorio de imágenes
  const filteredRepoItems = useMemo(() => {
    const term = repoSearch.trim().toLowerCase();
    return repoItems.filter((item) => {
      if (repoFilter === 'product' && !item.in_current_product) return false;
      if (repoFilter === 'others' && item.in_current_product) return false;
      if (!term) return true;
      return (
        String(item.filename || '').toLowerCase().includes(term) ||
        String(item.alt_text || '').toLowerCase().includes(term) ||
        String(item.product_name || '').toLowerCase().includes(term) ||
        String(item.sku_prefix || '').toLowerCase().includes(term)
      );
    });
  }, [repoItems, repoSearch, repoFilter]);

  const canTargetActiveScope = useMemo(() => {
    if (activeScope === 'product') return true;
    if (activeScope === 'variant') return Boolean(selectedVariantId);
    return Boolean(selectedAttributeId && selectedAttributeValueId && currentAttrValue?.variantIds.length);
  }, [activeScope, selectedVariantId, selectedAttributeId, selectedAttributeValueId, currentAttrValue]);

  const activeTargetLabel = useMemo(() => {
    if (activeScope === 'product') {
      return `Producto general (${product?.name || ''})`;
    }
    if (activeScope === 'attribute' && currentAxis && currentAttrValue) {
      return `${currentAxis.name}: ${currentAttrValue.valueLabel} (${currentAttrValue.variantIds.length} variante${currentAttrValue.variantIds.length === 1 ? '' : 's'})`;
    }
    if (activeScope === 'variant' && currentVariant) {
      return `Variante ${currentVariant.sku} · ${currentVariant.variant_label || 'Estándar'}`;
    }
    return 'Selecciona un destino';
  }, [activeScope, product, currentAxis, currentAttrValue, currentVariant]);

  // Cola de archivos seleccionados / arrastrados / tomados con cámara
  const addFilesToQueue = (fileList) => {
    const valid = Array.from(fileList || []).filter((f) => f && f.type.startsWith('image/'));
    if (valid.length === 0) return;

    const nextItems = valid.map((file) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      name: file.name || 'Foto de cámara',
      sizeLabel: formatBytes(file.size),
    }));

    setQueuedFiles((prev) => [...prev, ...nextItems]);
    setError('');
    setNotice('');
  };

  const removeQueuedFile = (id) => {
    setQueuedFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const clearQueuedFiles = () => {
    queuedFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setQueuedFiles([]);
  };

  // Dropzone de archivos
  const handleDropzoneOver = (e) => {
    e.preventDefault();
    if (!isDropActive) setIsDropActive(true);
  };

  const handleDropzoneLeave = (e) => {
    e.preventDefault();
    setIsDropActive(false);
  };

  const handleDropzoneDrop = (e) => {
    e.preventDefault();
    setIsDropActive(false);
    if (e.dataTransfer?.files?.length) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  const refreshImages = async () => {
    if (!product) return;
    const res = await productService.getImages(product.id);
    setImages(res.data || []);
  };

  // Subir archivos nuevos en cola
  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!canTargetActiveScope || queuedFiles.length === 0 || saving) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      for (let i = 0; i < queuedFiles.length; i += 1) {
        const entry = queuedFiles[i];
        const formData = new FormData();
        formData.append('image', entry.file);
        formData.append('scope', activeScope);
        formData.append('alt_text', altText.trim() || product.name || '');
        formData.append('is_primary', isPrimary && i === 0 ? '1' : '0');

        if (activeScope === 'variant') {
          formData.append('variant_id', selectedVariantId);
        } else if (activeScope === 'attribute') {
          formData.append('attribute_id', selectedAttributeId);
          formData.append('attribute_value_id', selectedAttributeValueId);
        }

        await productService.uploadImage(product.id, formData);
      }

      clearQueuedFiles();
      setIsPrimary(false);
      setRepoLoaded(false);
      await refreshImages();
      setNotice('Imagen(es) guardada(s) correctamente.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Asignar imágenes seleccionadas del Repositorio R2
  const toggleRepoSelect = (objectKey) => {
    setSelectedRepoKeys((prev) =>
      prev.includes(objectKey) ? prev.filter((k) => k !== objectKey) : [...prev, objectKey]
    );
  };

  const handleAssignFromRepo = async () => {
    if (!canTargetActiveScope || selectedRepoKeys.length === 0 || saving) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      for (let i = 0; i < selectedRepoKeys.length; i += 1) {
        const objectKey = selectedRepoKeys[i];
        const payload = {
          existing_object_key: objectKey,
          scope: activeScope,
          alt_text: altText.trim() || product.name || '',
          is_primary: isPrimary && i === 0,
        };
        if (activeScope === 'variant') {
          payload.variant_id = Number(selectedVariantId);
        } else if (activeScope === 'attribute') {
          payload.attribute_id = Number(selectedAttributeId);
          payload.attribute_value_id = Number(selectedAttributeValueId);
        }
        await productService.assignExistingImage(product.id, payload);
      }

      setSelectedRepoKeys([]);
      setIsPrimary(false);
      await refreshImages();
      setNotice('Imagen(es) del repositorio asignada(s) correctamente.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  // Reordenar galería (Drag & Drop o flechas táctiles) -> #1 pasa a ser la principal automáticamente
  const applyReorder = async (orderedKeys) => {
    if (!canTargetActiveScope || orderedKeys.length === 0 || saving) return;
    setSaving(true);
    setError('');
    setNotice('');

    try {
      const payload = {
        scope: activeScope,
        ordered_keys: orderedKeys,
      };
      if (activeScope === 'variant') {
        payload.variant_id = Number(selectedVariantId);
      } else if (activeScope === 'attribute') {
        payload.attribute_id = Number(selectedAttributeId);
        payload.attribute_value_id = Number(selectedAttributeValueId);
      }

      const res = await productService.reorderImages(product.id, payload);
      setImages(res.data || []);
      setNotice('Orden actualizado. La primera imagen (#1) es ahora la principal.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleCardDragStart = (key) => {
    setDragKey(key);
  };

  const handleCardDragOver = (e, key) => {
    e.preventDefault();
    if (dragKey && dragKey !== key) {
      setDragOverKey(key);
    }
  };

  const handleCardDrop = (e, targetKey) => {
    e.preventDefault();
    const sourceKey = dragKey;
    setDragKey(null);
    setDragOverKey(null);
    if (!sourceKey || sourceKey === targetKey) return;

    const keys = activeGallery.map((item) => item.key);
    const fromIdx = keys.indexOf(sourceKey);
    const toIdx = keys.indexOf(targetKey);
    if (fromIdx === -1 || toIdx === -1) return;

    const reordered = [...keys];
    const [moved] = reordered.splice(fromIdx, 1);
    reordered.splice(toIdx, 0, moved);
    applyReorder(reordered);
  };

  const handleCardDragEnd = () => {
    setDragKey(null);
    setDragOverKey(null);
  };

  const handleMoveStep = (index, delta) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= activeGallery.length) return;
    const keys = activeGallery.map((item) => item.key);
    const reordered = [...keys];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(nextIndex, 0, moved);
    applyReorder(reordered);
  };

  const handleSetPrimary = async (item) => {
    if (saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const payload =
        activeScope === 'attribute'
          ? {
              attribute_id: Number(selectedAttributeId),
              attribute_value_id: Number(selectedAttributeValueId),
            }
          : {};
      const res = await productService.setPrimaryImage(item.representative.id, payload);
      setImages(res.data || []);
      setNotice('Imagen principal actualizada.');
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
      const params =
        activeScope === 'attribute'
          ? {
              attribute_id: selectedAttributeId,
              attribute_value_id: selectedAttributeValueId,
            }
          : {};
      const res = await productService.deleteImage(deleteTarget.representative.id, params);
      setImages(res.data || []);
      setDeleteTarget(null);
      setNotice('Imagen eliminada del alcance seleccionado.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <BaseModal
        isOpen={!!product}
        onClose={onClose}
        eyebrow={product?.sku_prefix}
        title={`Galería e Imágenes — ${product?.name || ''}`}
        size="xl"
        footer={
          <button type="button" className="admin-btn" onClick={onClose}>
            Cerrar
          </button>
        }
      >
        <div className="pimg-root">
          {/* 1. Selector de Jerarquía: Producto General vs Variantes */}
          <div className="pimg-scope-bar">
            <button
              type="button"
              className={`pimg-scope-card ${section === 'product' ? 'is-active' : ''}`}
              onClick={() => {
                setSection('product');
                setNotice('');
              }}
            >
              <div className="pimg-scope-thumb">
                {generalImages[0]?.image_url ? (
                  <img src={generalImages[0].image_url} alt={product?.name || 'General'} />
                ) : (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <path d="M21 15l-5-5L5 21" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </div>
              <div className="pimg-scope-meta">
                <div className="pimg-scope-title">
                  <span>Imagen del Producto (General)</span>
                  <span className="pimg-count-pill">{generalImages.length} foto(s)</span>
                </div>
                <p className="pimg-scope-desc">
                  Portada y galería que representan al producto completo en el catálogo.
                </p>
              </div>
            </button>

            <button
              type="button"
              className={`pimg-scope-card ${section === 'variants' ? 'is-active' : ''}`}
              onClick={() => {
                setSection('variants');
                setNotice('');
              }}
            >
              <div className="pimg-scope-thumb">
                {firstVariantThumb ? (
                  <img src={firstVariantThumb} alt="Variantes" />
                ) : (
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <rect x="3" y="3" width="8" height="8" rx="1.5" />
                    <rect x="13" y="3" width="8" height="8" rx="1.5" />
                    <rect x="3" y="13" width="8" height="8" rx="1.5" />
                    <rect x="13" y="13" width="8" height="8" rx="1.5" />
                  </svg>
                )}
              </div>
              <div className="pimg-scope-meta">
                <div className="pimg-scope-title">
                  <span>Imágenes de Variantes</span>
                  <span className="pimg-count-pill">
                    {variants.length} var. · {variantImagesCount} foto(s)
                  </span>
                </div>
                <p className="pimg-scope-desc">
                  Configura una foto compartida por atributo (ej. Color) o fotos por variante individual.
                </p>
              </div>
            </button>
          </div>

          {/* 2. Selector interno cuando está en sección Variantes */}
          {section === 'variants' && (
            <div className="pimg-variant-panel">
              {variants.length === 0 ? (
                <div className="pimg-empty-box">
                  <strong>Este producto aún no tiene variantes</strong>
                  Crea primero las variantes (color, talla, etc.) para asignarles fotos específicas.
                </div>
              ) : (
                <>
                  <div className="pimg-mode-row">
                    <div className="pimg-mode-segmented">
                      <button
                        type="button"
                        className={`pimg-mode-btn ${variantMode === 'attribute' ? 'is-active' : ''}`}
                        disabled={productAxes.length === 0}
                        onClick={() => {
                          setVariantMode('attribute');
                          setNotice('');
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M8 12h8M12 8v8" strokeLinecap="round" />
                        </svg>
                        Por Atributo Compartido
                      </button>
                      <button
                        type="button"
                        className={`pimg-mode-btn ${variantMode === 'variant' ? 'is-active' : ''}`}
                        onClick={() => {
                          setVariantMode('variant');
                          setNotice('');
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                          <path d="M4 7h16M4 12h16M4 17h10" strokeLinecap="round" />
                        </svg>
                        Por Variante Individual
                      </button>
                    </div>
                    <p className="pimg-helper-text">
                      {variantMode === 'attribute'
                        ? 'Una misma galería se aplica a todas las tallas/variantes del valor elegido (ej. todos los Negros).'
                        : 'Asigna fotos exclusivas a una única combinación específica (ej. solo Negro / M).'}
                    </p>
                  </div>

                  {variantMode === 'attribute' && productAxes.length > 0 && (
                    <>
                      <div className="pimg-axis-row">
                        <span className="pimg-axis-label">Agrupar por:</span>
                        {productAxes.map((axis) => (
                          <button
                            key={axis.attributeId}
                            type="button"
                            className={`pimg-axis-pill ${axis.attributeId === selectedAttributeId ? 'is-active' : ''}`}
                            onClick={() => {
                              setSelectedAttributeId(axis.attributeId);
                              setSelectedAttributeValueId(axis.values[0]?.valueId || '');
                            }}
                          >
                            {axis.name} ({axis.values.length})
                          </button>
                        ))}
                      </div>

                      {currentAxis && (
                        <div className="pimg-target-grid">
                          {currentAxis.values.map((val) => {
                            const summary = getAttributeValueSummary(val.variantIds);
                            const active = val.valueId === selectedAttributeValueId;
                            const detailText =
                              val.otherLabels.length > 0
                                ? `${val.variantIds.length} var. (${val.otherLabels.slice(0, 4).join(', ')}${val.otherLabels.length > 4 ? '…' : ''})`
                                : `${val.variantIds.length} variante(s)`;

                            return (
                              <button
                                key={val.valueId}
                                type="button"
                                className={`pimg-target-card ${active ? 'is-active' : ''}`}
                                onClick={() => setSelectedAttributeValueId(val.valueId)}
                              >
                                <div className="pimg-target-thumb">
                                  {summary.thumb ? (
                                    <img src={summary.thumb} alt={val.valueLabel} />
                                  ) : (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                                      <rect x="3" y="3" width="18" height="18" rx="2" />
                                      <path d="M21 15l-5-5L5 21" />
                                    </svg>
                                  )}
                                </div>
                                <div className="pimg-target-info">
                                  <span className="pimg-target-name">{val.valueLabel}</span>
                                  <span className="pimg-target-sub">{detailText}</span>
                                  <span className="pimg-target-sub">{summary.count} foto(s)</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {variantMode === 'variant' && (
                    <div className="pimg-target-grid">
                      {variants.map((v) => {
                        const summary = getVariantSummary(v.id);
                        const active = String(v.id) === String(selectedVariantId);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            className={`pimg-target-card ${active ? 'is-active' : ''}`}
                            onClick={() => setSelectedVariantId(String(v.id))}
                          >
                            <div className="pimg-target-thumb">
                              {summary.thumb ? (
                                <img src={summary.thumb} alt={v.variant_label || v.sku} />
                              ) : (
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                                  <rect x="3" y="3" width="18" height="18" rx="2" />
                                  <path d="M21 15l-5-5L5 21" />
                                </svg>
                              )}
                            </div>
                            <div className="pimg-target-info">
                              <span className="pimg-target-name">{v.variant_label || 'Estándar'}</span>
                              <span className="pimg-target-sub">{v.sku}</span>
                              <span className="pimg-target-sub">{summary.count} foto(s)</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Banner de destino activo */}
          {canTargetActiveScope && (
            <div className="pimg-context-banner">
              <span>
                Editando galería de: <strong>{activeTargetLabel}</strong>
              </span>
              <span className="pimg-count-pill">{activeGallery.length} imagen(es) en esta galería</span>
            </div>
          )}

          {error && <div className="admin-alert">{error}</div>}
          {notice && <div className="admin-badge">{notice}</div>}

          {/* 3. Panel de Carga: Subir/Arrastrar/Cámara vs Repositorio Existente */}
          {canTargetActiveScope && (
            <section className="pimg-source-panel">
              <div className="pimg-source-tabs">
                <button
                  type="button"
                  className={`pimg-source-tab ${sourceTab === 'upload' ? 'is-active' : ''}`}
                  onClick={() => setSourceTab('upload')}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Subir archivo o Tomar foto
                </button>
                <button
                  type="button"
                  className={`pimg-source-tab ${sourceTab === 'library' ? 'is-active' : ''}`}
                  onClick={() => setSourceTab('library')}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                    <rect x="3" y="3" width="7" height="7" rx="1" />
                    <rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" />
                    <rect x="14" y="14" width="7" height="7" rx="1" />
                  </svg>
                  Elegir del Repositorio
                </button>
              </div>

              {sourceTab === 'upload' ? (
                <form className="pimg-source-body" onSubmit={handleUploadSubmit}>
                  <div
                    className={`pimg-dropzone ${isDropActive ? 'is-dragover' : ''}`}
                    onDragOver={handleDropzoneOver}
                    onDragLeave={handleDropzoneLeave}
                    onDrop={handleDropzoneDrop}
                  >
                    <div className="pimg-dropzone-icon">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                        <path d="M12 16V4m0 0l-4 4m4-4l4 4" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" />
                      </svg>
                    </div>
                    <p className="pimg-dropzone-title">
                      Arrastra tus imágenes aquí o elige una opción
                    </p>
                    <p className="pimg-dropzone-sub">
                      JPG, PNG o WEBP (hasta 8 MB). Puedes agregar varias a la vez.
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
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        Seleccionar archivos
                      </button>
                      <button
                        type="button"
                        className="admin-btn"
                        onClick={() => cameraInputRef.current?.click()}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                          <path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z" strokeLinejoin="round" />
                          <circle cx="12" cy="13" r="4" />
                        </svg>
                        Tomar foto (Cámara)
                      </button>
                    </div>
                  </div>

                  {/* Previsualización inmediata de archivos por subir */}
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
                            aria-label="Quitar de la cola"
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
                      <label>Texto alternativo (Alt)</label>
                      <input
                        className="admin-input"
                        value={altText}
                        onChange={(e) => setAltText(e.target.value)}
                        placeholder="Descripción breve de la prenda..."
                      />
                    </div>
                    <div className="pimg-upload-submit">
                      <label className="admin-checkbox-row">
                        <input
                          type="checkbox"
                          checked={isPrimary}
                          onChange={(e) => setIsPrimary(e.target.checked)}
                        />
                        Poner como principal (#1)
                      </label>
                      <button
                        type="submit"
                        className="admin-btn admin-btn-primary"
                        disabled={saving || queuedFiles.length === 0}
                      >
                        {saving
                          ? 'Subiendo...'
                          : queuedFiles.length > 1
                          ? `Subir ${queuedFiles.length} imágenes`
                          : 'Subir imagen'}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="pimg-source-body">
                  <div className="pimg-repo-toolbar">
                    <input
                      className="admin-input pimg-repo-search"
                      placeholder="Buscar por nombre de producto, SKU o archivo..."
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                    />
                    <div className="pimg-repo-filters">
                      <button
                        type="button"
                        className={`pimg-axis-pill ${repoFilter === 'all' ? 'is-active' : ''}`}
                        onClick={() => setRepoFilter('all')}
                      >
                        Todas
                      </button>
                      <button
                        type="button"
                        className={`pimg-axis-pill ${repoFilter === 'product' ? 'is-active' : ''}`}
                        onClick={() => setRepoFilter('product')}
                      >
                        De este producto
                      </button>
                      <button
                        type="button"
                        className={`pimg-axis-pill ${repoFilter === 'others' ? 'is-active' : ''}`}
                        onClick={() => setRepoFilter('others')}
                      >
                        Otras / Bucket
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-sm"
                        disabled={repoLoading}
                        onClick={loadRepository}
                      >
                        Actualizar
                      </button>
                    </div>
                  </div>

                  {repoLoading ? (
                    <div className="pimg-skeleton-grid">
                      {[1, 2, 3, 4].map((n) => (
                        <div key={n} className="pimg-skeleton-card" />
                      ))}
                    </div>
                  ) : filteredRepoItems.length === 0 ? (
                    <div className="pimg-empty-box">
                      <strong>No se encontraron imágenes en el repositorio</strong>
                      Prueba cambiando el filtro o sube nuevas imágenes desde tu dispositivo.
                    </div>
                  ) : (
                    <div className="pimg-repo-grid">
                      {filteredRepoItems.map((item) => {
                        const selected = selectedRepoKeys.includes(item.object_key);
                        return (
                          <div
                            key={item.object_key}
                            className={`pimg-repo-card ${selected ? 'is-selected' : ''}`}
                            onClick={() => toggleRepoSelect(item.object_key)}
                          >
                            <div className="pimg-repo-thumb-wrap">
                              <img
                                src={item.image_url}
                                alt={item.alt_text || item.filename}
                                className="pimg-repo-thumb"
                                loading="lazy"
                              />
                              <span className="pimg-repo-check">
                                {selected && (
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                                    <path d="M5 13l4 4L19 7" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                )}
                              </span>
                              <button
                                type="button"
                                className="pimg-repo-zoom"
                                title="Ver tamaño completo"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setPreviewItem({
                                    url: item.image_url,
                                    label: item.product_name || item.filename,
                                  });
                                }}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                  <circle cx="11" cy="11" r="7" />
                                  <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
                                </svg>
                              </button>
                            </div>
                            <div className="pimg-repo-caption" title={item.product_name || item.filename}>
                              {item.product_name || item.filename}
                              <span className="pimg-repo-tag">
                                {item.in_current_product ? 'En este producto' : item.sku_prefix || item.filename}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="pimg-upload-footer">
                    <label className="admin-checkbox-row">
                      <input
                        type="checkbox"
                        checked={isPrimary}
                        onChange={(e) => setIsPrimary(e.target.checked)}
                      />
                      Colocar la primera seleccionada como principal (#1)
                    </label>
                    <button
                      type="button"
                      className="admin-btn admin-btn-primary"
                      disabled={saving || selectedRepoKeys.length === 0}
                      onClick={handleAssignFromRepo}
                    >
                      {saving
                        ? 'Asignando...'
                        : selectedRepoKeys.length > 0
                        ? `Asignar ${selectedRepoKeys.length} imagen(es)`
                        : 'Selecciona imágenes del repositorio'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 4. Galería Actual con Arrastrar y Soltar para Orden e Imagen Principal */}
          <section className="pimg-gallery-section">
            <div className="pimg-gallery-header">
              <h3 className="pimg-gallery-title">Galería actual</h3>
              {activeGallery.length > 1 && (
                <span className="pimg-gallery-hint">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01" strokeLinecap="round" strokeWidth="2.5" />
                  </svg>
                  Arrastra las tarjetas o usa ← → para cambiar el orden. La posición #1 es la imagen principal.
                </span>
              )}
            </div>

            {loading ? (
              <div className="pimg-skeleton-grid">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="pimg-skeleton-card" />
                ))}
              </div>
            ) : !canTargetActiveScope ? (
              <div className="pimg-empty-box">
                <strong>Selecciona un destino arriba</strong>
                Elige un atributo compartido o una variante para visualizar y administrar sus imágenes.
              </div>
            ) : activeGallery.length === 0 ? (
              <div className="pimg-empty-box">
                <strong>Sin imágenes en esta galería</strong>
                Sube fotos, toma una con tu cámara o elige una del repositorio para comenzar.
              </div>
            ) : (
              <div className="pimg-gallery-grid">
                {activeGallery.map((item, idx) => {
                  const isFirst = idx === 0;
                  const img = item.representative;
                  const isDragging = dragKey === item.key;
                  const isDragOver = dragOverKey === item.key;

                  return (
                    <article
                      key={item.key}
                      draggable={!saving}
                      onDragStart={() => handleCardDragStart(item.key)}
                      onDragOver={(e) => handleCardDragOver(e, item.key)}
                      onDrop={(e) => handleCardDrop(e, item.key)}
                      onDragEnd={handleCardDragEnd}
                      className={`pimg-card ${isFirst ? 'is-primary' : ''} ${isDragging ? 'is-dragging' : ''} ${isDragOver ? 'is-drag-over' : ''}`}
                    >
                      <div className="pimg-card-media">
                        <img
                          src={img.image_url}
                          alt={img.alt_text || product?.name}
                          className="pimg-card-img"
                          onClick={() =>
                            setPreviewItem({
                              url: img.image_url,
                              label: img.alt_text || product?.name || 'Vista previa',
                            })
                          }
                        />
                        <span className={`pimg-order-badge ${isFirst ? 'is-primary' : ''}`}>
                          {isFirst ? '#1 Principal' : `#${idx + 1}`}
                        </span>
                        <span className="pimg-drag-handle" title="Arrastra para reordenar">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <circle cx="9" cy="6" r="1" />
                            <circle cx="9" cy="12" r="1" />
                            <circle cx="9" cy="18" r="1" />
                            <circle cx="15" cy="6" r="1" />
                            <circle cx="15" cy="12" r="1" />
                            <circle cx="15" cy="18" r="1" />
                          </svg>
                        </span>
                      </div>

                      <div className="pimg-card-body">
                        <div className="pimg-card-badges">
                          {activeScope === 'attribute' ? (
                            <span className="pimg-shared-tag">
                              En {item.sharedCount}/{item.totalTargetCount} variantes
                            </span>
                          ) : (
                            <span className="pimg-shared-tag">
                              {activeScope === 'product' ? 'Portada general' : currentVariant?.sku || 'Variante'}
                            </span>
                          )}
                        </div>
                        <span className="pimg-card-alt" title={img.alt_text || img.filename}>
                          {img.alt_text || img.filename}
                        </span>

                        <div className="pimg-card-actions">
                          <div className="pimg-move-group">
                            <button
                              type="button"
                              className="pimg-icon-btn"
                              title="Mover a la izquierda"
                              disabled={saving || idx === 0}
                              onClick={() => handleMoveStep(idx, -1)}
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              className="pimg-icon-btn"
                              title="Mover a la derecha"
                              disabled={saving || idx === activeGallery.length - 1}
                              onClick={() => handleMoveStep(idx, 1)}
                            >
                              →
                            </button>
                          </div>

                          <div className="pimg-move-group">
                            <button
                              type="button"
                              className={`pimg-icon-btn is-star ${isFirst ? 'is-active' : ''}`}
                              title={isFirst ? 'Es la imagen principal' : 'Marcar como principal (#1)'}
                              disabled={saving || isFirst}
                              onClick={() => handleSetPrimary(item)}
                            >
                              ★
                            </button>
                            <button
                              type="button"
                              className="pimg-icon-btn is-danger"
                              title="Eliminar imagen"
                              disabled={saving}
                              onClick={() => setDeleteTarget(item)}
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

      {/* Lightbox de vista ampliada */}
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

      {/* Confirmación de borrado */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="Eliminar imagen"
        message={
          activeScope === 'attribute' && currentAxis && currentAttrValue
            ? `¿Quitar esta imagen de todas las variantes con ${currentAxis.name} "${currentAttrValue.valueLabel}"? Si sigue usándose en otro producto, el archivo se conservará en el repositorio.`
            : '¿Quitar esta imagen de la galería? Si sigue usándose en otro lugar, el archivo se conservará en el repositorio.'
        }
        confirmText="Eliminar"
        loading={saving}
      />
    </>
  );
}
