export function openConfirmationDialog(content, resolve, signal) {
  if (signal?.aborted) return resolve(false);
  const dialog = document.createElement("dialog");
  dialog.className = "assistant-review";
  dialog.setAttribute("aria-labelledby", "assistant-review-title");
  dialog.setAttribute("aria-describedby", "assistant-review-description");
  const heading = document.createElement("h2");
  heading.id = "assistant-review-title";
  heading.textContent = content.title;
  heading.tabIndex = -1;
  heading.autofocus = true;
  const sentence = document.createElement("p");
  sentence.id = "assistant-review-description";
  sentence.textContent = content.sentence;
  dialog.append(heading, sentence);

  const exact = document.createElement("details");
  const exactLabel = document.createElement("summary");
  exactLabel.textContent = "Technical details";
  const exactText = document.createElement("pre");
  exactText.textContent = content.exact;
  exact.append(exactLabel, exactText);

  const entries = Object.entries(content.details);
  if (entries.length) {
    const list = document.createElement("dl");
    for (const [label, value] of entries) {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = String(value);
      list.append(term, description);
    }
    dialog.append(list);
  } else {
    exact.open = true;
  }

  const confirmButton = document.createElement("button");
  confirmButton.textContent = content.confirm;
  confirmButton.setAttribute("data-scan-target", "");
  confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
  const decline = () => dialog.close("decline");
  const declineButton = document.createElement("button");
  declineButton.className = "assistant-decline";
  declineButton.textContent = content.decline;
  declineButton.setAttribute("data-scan-target", "");
  declineButton.addEventListener("click", decline);
  signal?.addEventListener("abort", decline, { once: true });
  dialog.addEventListener("close", () => {
    signal?.removeEventListener("abort", decline);
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  });
  dialog.append(exact, confirmButton, declineButton);
  document.body.append(dialog);
  dialog.showModal();
}
