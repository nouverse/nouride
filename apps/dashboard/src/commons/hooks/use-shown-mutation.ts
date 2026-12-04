/**
 * A mutation whose press sends what the screen shows at that moment.
 *
 * TanStack's `useMutation` takes a render's options in an effect, after the render is drawn: for that moment a press runs
 * the function of the render before. A form whose function reads its own fields sent the values from before the last
 * change: the setup's Sign in, pressed the instant it was drawn, signed in no app, and that one was handed its values.
 * The mutations that read their page's state the same way take this instead: the function is the drawn
 * render's, kept as React commits it (a layout effect runs before anything can press what was drawn), so the values
 * sent are the ones on the screen. Its other options are `useMutation`'s, as they were.
 */

import { useLayoutEffect, useRef } from "react";
import { useMutation, type DefaultError, type UseMutationOptions, type UseMutationResult } from "@tanstack/react-query";

export function useShownMutation<TData = unknown, TError = DefaultError, TVariables = void, TContext = unknown>(
  options: UseMutationOptions<TData, TError, TVariables, TContext>,
): UseMutationResult<TData, TError, TVariables, TContext> {
  const shown = useRef(options.mutationFn);
  useLayoutEffect(() => {
    shown.current = options.mutationFn;
  });
  return useMutation({
    ...options,
    mutationFn: (...args: Parameters<NonNullable<typeof options.mutationFn>>) => {
      const run = shown.current;
      if (!run) throw new Error("This mutation has no function to run.");
      return run(...args);
    },
  });
}
