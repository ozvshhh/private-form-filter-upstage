"use client";

import WorkScreen from '../components/work/WorkScreen';
import { useWorkspace } from '../components/WorkspaceProvider';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function WorkPage() {
  const { files, isStorageLoading } = useWorkspace();
  const router = useRouter();

  useEffect(() => {
    if (isStorageLoading) return;
    if (!files.some((f) => f.stage === 'ready')) {
      router.replace('/');
    }
  }, [files, router, isStorageLoading]);

  return <WorkScreen />;
}
