'use client';

import React, { Suspense } from 'react';
import { SportDashboard } from '@/components/body/SportDashboard';

export default function SportPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-muted">Загрузка…</div>}>
      <SportDashboard />
    </Suspense>
  );
}
