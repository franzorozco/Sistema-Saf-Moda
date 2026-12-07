<?php

namespace App\Models;

use App\Support\StoragePath;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Storage;

class BranchImage extends Model
{
    protected $table = 'branch_images';

    protected $casts = [
        'branch_id' => 'int',
        'is_primary' => 'bool',
        'sort_order' => 'int',
    ];

    protected $fillable = [
        'branch_id',
        'image_url',
        'caption',
        'is_primary',
        'sort_order',
    ];

    protected $appends = ['filename', 'object_key'];

    public function getFilenameAttribute(): string
    {
        $raw = (string) ($this->attributes['image_url'] ?? '');
        return $raw !== '' ? basename($raw) : '';
    }

    public function getObjectKeyAttribute(): string
    {
        $raw = trim((string) ($this->attributes['image_url'] ?? ''));
        if ($raw === '' || str_starts_with($raw, 'http://') || str_starts_with($raw, 'https://')) {
            return $raw;
        }
        if (str_contains($raw, '/')) {
            return ltrim($raw, '/');
        }
        return StoragePath::objectKey(StoragePath::BRANCHES, $raw);
    }

    public function getImageUrlAttribute($value): ?string
    {
        if (empty($value)) {
            return null;
        }

        if (str_starts_with($value, 'http://') || str_starts_with($value, 'https://')) {
            return $value;
        }

        $baseUrl = rtrim((string) config('storage_paths.public_url', ''), '/');
        $cleanKey = str_contains($value, '/')
            ? ltrim($value, '/')
            : StoragePath::objectKey(StoragePath::BRANCHES, $value);

        if ($baseUrl !== '') {
            return "{$baseUrl}/{$cleanKey}";
        }

        return Storage::disk('public')->url($cleanKey);
    }

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }
}
