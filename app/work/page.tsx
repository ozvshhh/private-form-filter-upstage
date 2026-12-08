"use client";

import WorkScreen from '../components/work/WorkScreen';
import { useWorkspace } from '../components/WorkspaceProvider';

export default function WorkPage() {
  const { files } = useWorkspace();
  return <WorkScreen />;
}
