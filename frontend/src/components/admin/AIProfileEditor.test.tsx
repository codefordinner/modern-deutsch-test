import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AIProfileEditor } from "./AIProfileEditor";

const renderEditor = (prompt: string, defaultPrompt?: string) =>
  renderToStaticMarkup(
    <AIProfileEditor
      id="wordFill"
      title="Профиль: заполнение слов"
      promptLabel="Промпт заполнения слов"
      showSeverity={false}
      value={{ model: "", prompt, severity: 3 }}
      defaultPrompt={defaultPrompt}
      models={[]}
      busy={false}
      onChange={() => {}}
      onReset={() => {}}
    />,
  );

describe("AIProfileEditor", () => {
  it("marks the current default prompt in the profile summary", () => {
    const markup = renderEditor("Исходный текст", "Исходный текст");
    expect(markup).toContain('class="ai-profile-default-badge">Промпт по умолчанию</span>');
  });

  it("does not mark an edited prompt or an unknown default", () => {
    expect(renderEditor("Свой текст", "Исходный текст")).not.toContain("Промпт по умолчанию");
    expect(renderEditor("")).not.toContain("Промпт по умолчанию");
  });
});
