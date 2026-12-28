"use client";

import { useRouter } from "next/navigation";
import { RequireAuth } from "@/components/auth/require-auth";
import { MomentComposer } from "@/components/moment/moment-composer";
import { useAuth } from "@/lib/auth";

function Composer() {
  const { user } = useAuth();
  const router = useRouter();
  return user ? <MomentComposer open userId={user.id} onClose={() => router.replace("/moments")} /> : null;
}

export default function CreateMomentPage() {
  return <RequireAuth><Composer /></RequireAuth>;
}
