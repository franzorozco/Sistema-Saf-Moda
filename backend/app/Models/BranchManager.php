<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BranchManager extends Model
{
    protected $table = 'branch_managers';

    protected $casts = [
        'branch_id' => 'int',
        'employee_id' => 'int',
        'is_primary' => 'bool',
    ];

    protected $fillable = [
        'branch_id',
        'employee_id',
        'manager_name',
        'role_label',
        'phone',
        'email',
        'is_primary',
    ];

    public function branch()
    {
        return $this->belongsTo(Branch::class);
    }

    public function employee()
    {
        return $this->belongsTo(Employee::class);
    }
}
