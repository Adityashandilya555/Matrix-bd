// Vitest global setup — adds jest-dom matchers (toBeInTheDocument, etc.).
import '@testing-library/jest-dom';

// jsdom has <dialog> but not its modal methods.
const dialog = window.HTMLDialogElement.prototype;
if (!dialog.showModal) {
  dialog.showModal = function showModal() { this.open = true; };
  dialog.close = function close() { this.open = false; this.dispatchEvent(new Event('close')); };
}
