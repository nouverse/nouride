/**
 * A question an agent asked with the choices to pick from (`ask_choice`), drawn as its answer with a button for each.
 *
 * The question went out through the chat's connection, and the dashboard's keeps nothing it sends: the chat showed only
 * what the agent said after it ("Waiting for your choice."), and no choice to make. Now the turn keeps it. A press sends
 * the choice's words as the person's next message, as a typed answer does, and as a press on a chat app's button does.
 *
 * Pressable only on the conversation's newest turn, while nothing runs: once anything was said after it, the question
 * was answered or passed over, and its choices are shown as they were, for reading.
 *
 * Held from the first press: a second press in the same instant (a double tap) came before the send showed as under
 * way, and sent a second answer. Let go once the chat stops offering the choices, so a send that failed can be pressed
 * again when they come back.
 */

import type { ChatQuestion } from "@nouride/wire";
import { useEffect, useRef, useState } from "react";
import { Markdown } from "@/commons/components/ui/Markdown";

export function ChoiceQuestion({ question, onChoose }: { question: ChatQuestion; onChoose?: ((choice: string) => void) | undefined }) {
  const pressed = useRef(false);
  const [held, setHeld] = useState(false);
  const offered = onChoose !== undefined;
  useEffect(() => {
    if (offered) return;
    pressed.current = false;
    setHeld(false);
  }, [offered]);
  const press = (choice: string) => {
    if (!onChoose || pressed.current) return;
    pressed.current = true;
    setHeld(true);
    onChoose(choice);
  };
  return (
    <div className="space-y-2.5" data-question>
      <div className="w-full min-w-0 text-sm leading-relaxed text-base-content/90 [overflow-wrap:anywhere]">
        <Markdown source={question.text} />
      </div>
      <div className="flex flex-col items-start gap-1.5" role="group" aria-label="Choices">
        {question.choices.map((choice) => (
          <button
            key={choice}
            type="button"
            data-choice={choice}
            disabled={!onChoose || held}
            onClick={() => press(choice)}
            className="btn btn-sm h-auto min-h-8 max-w-full justify-start whitespace-normal rounded-2xl border-0 bg-primary/10 py-1.5 text-left font-normal text-primary transition-transform hover:bg-primary/20 active:scale-[0.97] disabled:bg-base-content/5 disabled:text-base-content/65"
          >
            {choice}
          </button>
        ))}
      </div>
    </div>
  );
}
