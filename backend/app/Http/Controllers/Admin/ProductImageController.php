<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Services\Storage\ImageStorageService;
use App\Support\StoragePath;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class ProductImageController extends Controller
{
    use ApiResponse;

    public function __construct(private readonly ImageStorageService $storageService)
    {
    }

    public function index(string $productId): JsonResponse
    {
        $product = Product::findOrFail($productId);

        $images = ProductImage::with('product_variant:id,sku,variant_label')
            ->where('product_id', $product->id)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($images, 'Imágenes obtenidas');
    }

    public function library(Request $request): JsonResponse
    {
        $search = trim((string) $request->query('search', ''));
        $currentProductId = $request->query('product_id') ? (int) $request->query('product_id') : null;
        $needle = $search !== '' ? mb_strtolower($search) : null;

        $dbImages = ProductImage::with('product:id,name,sku_prefix')
            ->orderByDesc('id')
            ->limit(300)
            ->get();

        $byKey = [];

        foreach ($dbImages as $img) {
            $objectKey = $img->object_key;
            if ($objectKey === '') {
                continue;
            }

            if (!isset($byKey[$objectKey])) {
                $byKey[$objectKey] = [
                    'object_key' => $objectKey,
                    'filename' => $img->filename,
                    'image_url' => $img->image_url,
                    'alt_text' => $img->alt_text ?: ($img->product?->name ?? $img->filename),
                    'product_id' => $img->product_id,
                    'product_name' => $img->product?->name,
                    'sku_prefix' => $img->product?->sku_prefix,
                    'in_current_product' => $currentProductId !== null && (int) $img->product_id === $currentProductId,
                    'source' => 'catalog',
                ];
            } elseif ($currentProductId !== null && (int) $img->product_id === $currentProductId) {
                $byKey[$objectKey]['in_current_product'] = true;
            }
        }

        // Complementar con archivos que existan directamente en el bucket R2 / disco
        try {
            $disk = $this->storageService->activeDisk();
            $dirs = [
                StoragePath::directory(StoragePath::PRODUCTS),
                StoragePath::directory(StoragePath::PRODUCT_VARIANTS),
                StoragePath::directory(StoragePath::PURCHASE_ITEMS),
            ];
            $baseUrl = rtrim((string) config('storage_paths.public_url', ''), '/');

            foreach ($dirs as $dir) {
                $files = Storage::disk($disk)->files($dir);
                foreach ($files as $path) {
                    $cleanKey = ltrim((string) $path, '/');
                    if ($cleanKey === '' || isset($byKey[$cleanKey])) {
                        continue;
                    }
                    $ext = strtolower(pathinfo($cleanKey, PATHINFO_EXTENSION));
                    if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'], true)) {
                        continue;
                    }
                    $url = $baseUrl !== ''
                        ? "{$baseUrl}/{$cleanKey}"
                        : Storage::disk('public')->url($cleanKey);

                    $byKey[$cleanKey] = [
                        'object_key' => $cleanKey,
                        'filename' => basename($cleanKey),
                        'image_url' => $url,
                        'alt_text' => basename($cleanKey),
                        'product_id' => null,
                        'product_name' => 'Repositorio R2',
                        'sku_prefix' => dirname($cleanKey),
                        'in_current_product' => false,
                        'source' => 'bucket',
                    ];
                }
            }
        } catch (\Throwable) {
            // Si el listado de R2 falla o no está configurado, devolver las de BD sin bloquear
        }

        $items = array_values($byKey);

        if ($needle !== null) {
            $items = array_values(array_filter($items, function ($item) use ($needle) {
                return str_contains(mb_strtolower((string) $item['filename']), $needle)
                    || str_contains(mb_strtolower((string) ($item['alt_text'] ?? '')), $needle)
                    || str_contains(mb_strtolower((string) ($item['product_name'] ?? '')), $needle)
                    || str_contains(mb_strtolower((string) ($item['sku_prefix'] ?? '')), $needle);
            }));
        }

        return $this->success($items, 'Repositorio de imágenes obtenido');
    }

    public function store(Request $request, string $productId): JsonResponse
    {
        $product = Product::findOrFail($productId);

        $validated = $request->validate([
            'image' => ['required_without:existing_object_key', 'nullable', 'image', 'max:8192'],
            'existing_object_key' => ['required_without:image', 'nullable', 'string', 'max:255'],
            'scope' => ['required', 'in:product,variant,attribute'],
            'variant_id' => ['required_if:scope,variant', 'nullable', 'integer', 'exists:product_variants,id'],
            'attribute_id' => ['required_if:scope,attribute', 'nullable', 'integer', 'exists:attributes,id'],
            'attribute_value_id' => ['required_if:scope,attribute', 'nullable', 'integer', 'exists:attribute_values,id'],
            'alt_text' => ['nullable', 'string', 'max:180'],
            'is_primary' => ['nullable', 'boolean'],
        ]);

        $storageKey = ($validated['scope'] === 'variant' || $validated['scope'] === 'attribute')
            ? StoragePath::PRODUCT_VARIANTS
            : StoragePath::PRODUCTS;

        $directory = StoragePath::directory($storageKey);
        $uploadedFresh = false;

        if ($request->hasFile('image')) {
            $storedValue = $this->storageService->uploadFile(
                $request->file('image'),
                $directory
            );
            $uploadedFresh = true;
        } else {
            // Reutilizar archivo existente del repositorio (guardamos su object_key completo)
            $storedValue = ltrim(trim((string) $validated['existing_object_key']), '/');
        }

        $wantPrimary = filter_var($validated['is_primary'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $altText = !empty($validated['alt_text']) ? trim($validated['alt_text']) : $product->name;

        $created = DB::transaction(function () use ($product, $validated, $storedValue, $wantPrimary, $altText) {
            if ($validated['scope'] === 'product') {
                return [$this->attachImageToTarget($product->id, null, $storedValue, $altText, $wantPrimary)];
            }

            if ($validated['scope'] === 'variant') {
                $variantId = (int) $validated['variant_id'];
                return [$this->attachImageToTarget($product->id, $variantId, $storedValue, $altText, $wantPrimary)];
            }

            // scope === 'attribute': asignar la misma imagen a todas las variantes del producto con ese atributo/valor
            $matchingVariantIds = ProductVariant::where('product_id', $product->id)
                ->whereHas('variant_attribute_values', function ($q) use ($validated) {
                    $q->where('attribute_id', $validated['attribute_id'])
                        ->where('attribute_value_id', $validated['attribute_value_id']);
                })
                ->pluck('id');

            $records = [];
            foreach ($matchingVariantIds as $vId) {
                $records[] = $this->attachImageToTarget($product->id, (int) $vId, $storedValue, $altText, $wantPrimary);
            }

            return $records;
        });

        if (count($created) === 0) {
            if ($uploadedFresh) {
                $this->storageService->deleteFile($directory, $storedValue);
            }
            return $this->error('No se encontraron variantes que coincidan con ese atributo.', 422);
        }

        return $this->success($created, 'Imagen asignada correctamente', 201);
    }

    public function reorder(Request $request, string $productId): JsonResponse
    {
        $product = Product::findOrFail($productId);

        $validated = $request->validate([
            'scope' => ['required', 'in:product,variant,attribute'],
            'variant_id' => ['required_if:scope,variant', 'nullable', 'integer', 'exists:product_variants,id'],
            'attribute_id' => ['required_if:scope,attribute', 'nullable', 'integer', 'exists:attributes,id'],
            'attribute_value_id' => ['required_if:scope,attribute', 'nullable', 'integer', 'exists:attribute_values,id'],
            'ordered_keys' => ['required', 'array', 'min:1'],
            'ordered_keys.*' => ['required', 'string', 'max:255'],
        ]);

        $orderedKeys = array_values(array_unique(array_map(fn ($k) => ltrim(trim($k), '/'), $validated['ordered_keys'])));

        DB::transaction(function () use ($product, $validated, $orderedKeys) {
            $targetVariantIds = [];

            if ($validated['scope'] === 'product') {
                $targetVariantIds = [null];
            } elseif ($validated['scope'] === 'variant') {
                $targetVariantIds = [(int) $validated['variant_id']];
            } else {
                $targetVariantIds = ProductVariant::where('product_id', $product->id)
                    ->whereHas('variant_attribute_values', function ($q) use ($validated) {
                        $q->where('attribute_id', $validated['attribute_id'])
                            ->where('attribute_value_id', $validated['attribute_value_id']);
                    })
                    ->pluck('id')
                    ->map(fn ($id) => (int) $id)
                    ->all();
            }

            foreach ($targetVariantIds as $vId) {
                $query = ProductImage::where('product_id', $product->id);
                if ($vId === null) {
                    $query->whereNull('variant_id');
                } else {
                    $query->where('variant_id', $vId);
                }

                $rows = $query->get();
                $rankMap = array_flip($orderedKeys);
                $fallbackRank = count($orderedKeys);

                $sortedRows = $rows->sortBy(function (ProductImage $row) use ($rankMap, &$fallbackRank) {
                    $key = $row->object_key;
                    return $rankMap[$key] ?? ($fallbackRank++);
                })->values();

                foreach ($sortedRows as $idx => $row) {
                    $row->sort_order = $idx;
                    $row->is_primary = ($idx === 0);
                    $row->save();
                }
            }
        });

        $updated = ProductImage::with('product_variant:id,sku,variant_label')
            ->where('product_id', $product->id)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($updated, 'Orden e imagen principal actualizados');
    }

    public function setPrimary(Request $request, string $imageId): JsonResponse
    {
        $image = ProductImage::findOrFail($imageId);
        $attributeId = $request->input('attribute_id');
        $attributeValueId = $request->input('attribute_value_id');

        DB::transaction(function () use ($image, $attributeId, $attributeValueId) {
            if ($attributeId && $attributeValueId) {
                $targetKey = $image->object_key;
                $matchingVariantIds = ProductVariant::where('product_id', $image->product_id)
                    ->whereHas('variant_attribute_values', function ($q) use ($attributeId, $attributeValueId) {
                        $q->where('attribute_id', (int) $attributeId)
                            ->where('attribute_value_id', (int) $attributeValueId);
                    })
                    ->pluck('id');

                foreach ($matchingVariantIds as $vId) {
                    $rows = ProductImage::where('product_id', $image->product_id)
                        ->where('variant_id', $vId)
                        ->orderBy('sort_order')
                        ->orderBy('id')
                        ->get();

                    $order = 1;
                    foreach ($rows as $row) {
                        if ($row->object_key === $targetKey) {
                            $row->update(['is_primary' => true, 'sort_order' => 0]);
                        } else {
                            $row->update(['is_primary' => false, 'sort_order' => $order++]);
                        }
                    }
                }
                return;
            }

            $query = ProductImage::where('product_id', $image->product_id);
            if ($image->variant_id) {
                $query->where('variant_id', $image->variant_id);
            } else {
                $query->whereNull('variant_id');
            }

            $rows = $query->orderBy('sort_order')->orderBy('id')->get();
            $order = 1;
            foreach ($rows as $row) {
                if ($row->id === $image->id) {
                    $row->update(['is_primary' => true, 'sort_order' => 0]);
                } else {
                    $row->update(['is_primary' => false, 'sort_order' => $order++]);
                }
            }
        });

        $allImages = ProductImage::with('product_variant:id,sku,variant_label')
            ->where('product_id', $image->product_id)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($allImages, 'Imagen principal actualizada');
    }

    public function destroy(Request $request, string $imageId): JsonResponse
    {
        $image = ProductImage::findOrFail($imageId);
        $productId = $image->product_id;
        $targetObjectKey = $image->object_key;
        $rawFilename = basename($targetObjectKey);

        $attributeId = $request->query('attribute_id');
        $attributeValueId = $request->query('attribute_value_id');

        DB::transaction(function () use ($image, $productId, $targetObjectKey, $attributeId, $attributeValueId) {
            if ($attributeId && $attributeValueId) {
                $matchingVariantIds = ProductVariant::where('product_id', $productId)
                    ->whereHas('variant_attribute_values', function ($q) use ($attributeId, $attributeValueId) {
                        $q->where('attribute_id', (int) $attributeId)
                            ->where('attribute_value_id', (int) $attributeValueId);
                    })
                    ->pluck('id');

                $toDelete = ProductImage::where('product_id', $productId)
                    ->whereIn('variant_id', $matchingVariantIds)
                    ->get()
                    ->filter(fn (ProductImage $row) => $row->object_key === $targetObjectKey);

                foreach ($toDelete as $row) {
                    $row->delete();
                }

                // Asegurar que cada variante afectada mantenga alguna imagen principal si aún le quedan fotos
                foreach ($matchingVariantIds as $vId) {
                    $this->normalizeScopeOrder($productId, (int) $vId);
                }
            } else {
                $variantId = $image->variant_id;
                $image->delete();
                $this->normalizeScopeOrder($productId, $variantId);
            }
        });

        // Verificar si el archivo sigue referenciado en cualquier otro ProductImage
        $stillReferenced = ProductImage::where('image_url', $targetObjectKey)
            ->orWhere('image_url', $rawFilename)
            ->exists();

        // Solo eliminar físicamente del bucket si pertenece a catalog/ y ya nadie lo referencia
        $isCatalogPath = str_starts_with($targetObjectKey, 'catalog/');
        if (!$stillReferenced && $isCatalogPath) {
            $dir = dirname($targetObjectKey);
            $this->storageService->deleteFile($dir, $rawFilename);
        }

        $remaining = ProductImage::with('product_variant:id,sku,variant_label')
            ->where('product_id', $productId)
            ->orderBy('sort_order')
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return $this->success($remaining, 'Imagen eliminada');
    }

    private function attachImageToTarget(
        int $productId,
        ?int $variantId,
        string $storedValue,
        string $altText,
        bool $wantPrimary
    ): ProductImage {
        $existingQuery = ProductImage::where('product_id', $productId);
        if ($variantId === null) {
            $existingQuery->whereNull('variant_id');
        } else {
            $existingQuery->where('variant_id', $variantId);
        }

        $existingRows = $existingQuery->orderBy('sort_order')->orderBy('id')->get();
        $candidateKey = str_contains($storedValue, '/')
            ? ltrim($storedValue, '/')
            : (($variantId ? 'catalog/variants' : 'catalog/products') . '/' . ltrim($storedValue, '/'));

        $duplicate = $existingRows->first(fn (ProductImage $row) => $row->object_key === $candidateKey);
        if ($duplicate) {
            if ($wantPrimary && !$duplicate->is_primary) {
                $nextOrder = 1;
                foreach ($existingRows as $row) {
                    if ($row->id === $duplicate->id) {
                        $row->update(['is_primary' => true, 'sort_order' => 0, 'alt_text' => $altText]);
                    } else {
                        $row->update(['is_primary' => false, 'sort_order' => $nextOrder++]);
                    }
                }
            }
            return $duplicate->fresh()->load('product_variant:id,sku,variant_label');
        }

        $isFirst = $existingRows->isEmpty();
        $makePrimary = $wantPrimary || $isFirst;

        if ($makePrimary) {
            $nextOrder = 1;
            foreach ($existingRows as $row) {
                $row->update(['is_primary' => false, 'sort_order' => $nextOrder++]);
            }
            $sortOrder = 0;
        } else {
            $sortOrder = ((int) ($existingRows->max('sort_order') ?? -1)) + 1;
        }

        $img = ProductImage::create([
            'product_id' => $productId,
            'variant_id' => $variantId,
            'image_url' => $storedValue,
            'alt_text' => $altText,
            'is_primary' => $makePrimary,
            'sort_order' => $sortOrder,
        ]);

        return $img->load('product_variant:id,sku,variant_label');
    }

    private function normalizeScopeOrder(int $productId, ?int $variantId): void
    {
        $query = ProductImage::where('product_id', $productId);
        if ($variantId === null) {
            $query->whereNull('variant_id');
        } else {
            $query->where('variant_id', $variantId);
        }

        $rows = $query->orderBy('sort_order')->orderByDesc('is_primary')->orderBy('id')->get();
        foreach ($rows as $idx => $row) {
            $row->update([
                'sort_order' => $idx,
                'is_primary' => ($idx === 0),
            ]);
        }
    }
}
