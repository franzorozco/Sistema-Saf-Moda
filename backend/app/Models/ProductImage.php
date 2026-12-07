<?php

namespace App\Models;

use App\Support\StoragePath;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Storage;

class ProductImage extends Model
{
	protected $table = 'product_images';
	public $timestamps = false;

	protected $casts = [
		'product_id' => 'int',
		'variant_id' => 'int',
		'is_primary' => 'bool',
		'sort_order' => 'int'
	];

	protected $fillable = [
		'product_id',
		'variant_id',
		'image_url',
		'alt_text',
		'is_primary',
		'sort_order'
	];

	protected $appends = [
		'filename',
		'object_key',
	];

	public function getObjectKeyAttribute(): string
	{
		$raw = trim((string) ($this->attributes['image_url'] ?? ''));
		if ($raw === '') {
			return '';
		}

		if (str_starts_with($raw, 'http://') || str_starts_with($raw, 'https://')) {
			$publicBase = rtrim((string) config('storage_paths.public_url', ''), '/');
			if ($publicBase !== '' && str_starts_with($raw, $publicBase . '/')) {
				return ltrim(substr($raw, strlen($publicBase . '/')), '/');
			}
			return $raw;
		}

		if (str_contains($raw, '/')) {
			return ltrim($raw, '/');
		}

		$storageKey = $this->variant_id ? StoragePath::PRODUCT_VARIANTS : StoragePath::PRODUCTS;

		return StoragePath::objectKey($storageKey, $raw);
	}

	public function getImageUrlAttribute($value): string
	{
		if (empty($value)) {
			return '';
		}

		if (str_starts_with($value, 'http://') || str_starts_with($value, 'https://')) {
			return $value;
		}

		if (str_contains($value, '/')) {
			$cleanKey = ltrim($value, '/');
			$baseUrl = rtrim((string) config('storage_paths.public_url', ''), '/');
			if ($baseUrl !== '') {
				return "{$baseUrl}/{$cleanKey}";
			}
			return Storage::disk('public')->url($cleanKey);
		}

		$storageKey = $this->variant_id ? StoragePath::PRODUCT_VARIANTS : StoragePath::PRODUCTS;

		return StoragePath::publicUrl($storageKey, $value) ?? $value;
	}

	public function getFilenameAttribute(): string
	{
		$raw = $this->attributes['image_url'] ?? '';
		return basename($raw);
	}

	public function product()
	{
		return $this->belongsTo(Product::class);
	}

	public function product_variant()
	{
		return $this->belongsTo(ProductVariant::class, 'variant_id');
	}
}
