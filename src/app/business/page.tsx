import React, { Suspense } from 'react';
import { BusinessDashboard } from '@/components/business/BusinessDashboard';

export default function BusinessPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center font-mono text-xs text-muted">
          Загрузка модуля Бизнес…
        </div>
      }
    >
      <BusinessDashboard />
    </Suspense>
  );
}
