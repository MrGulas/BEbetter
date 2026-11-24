import React, { Suspense } from 'react';
import { CollectionSpace } from '@/components/collections/CollectionSpace';

export default async function CollectionPage({
  params,
}: {
  params: Promise<{ type: string }>;
}) {
  const { type } = await params;

  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-muted">Загрузка коллекции…</div>
      }
    >
      <CollectionSpace collectionType={decodeURIComponent(type)} />
    </Suspense>
  );
}
