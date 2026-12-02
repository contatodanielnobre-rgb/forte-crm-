"use client";
import * as React from "react";
import { CloseOnDone } from "@/components/modal-button";
import { ActionButton } from "@/components/action-form";
import { unwrap, type ActionResult } from "@/lib/affiliates/result";

/** Versões de CloseOnDone/ActionButton que mostram a mensagem de erro real das ações de afiliados. */
export function AffForm({ action, ...rest }: Omit<React.ComponentProps<typeof CloseOnDone>, "action"> & { action: (fd: FormData) => Promise<ActionResult> }) {
  return <CloseOnDone action={unwrap(action)} {...rest} />;
}
export function AffButton({ action, ...rest }: Omit<React.ComponentProps<typeof ActionButton>, "action"> & { action: () => Promise<ActionResult> }) {
  return <ActionButton action={unwrap(action)} {...rest} />;
}
