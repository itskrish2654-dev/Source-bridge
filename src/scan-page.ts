const copyButton = document.querySelector<HTMLButtonElement>('#scan-copy-email');
copyButton?.addEventListener('click', async () => {
  const address = 'vaibhav.patil@source-bridge.in';
  const status = document.querySelector<HTMLElement>('#scan-footer-copy-status');
  if (!status) return;
  try {
    await navigator.clipboard.writeText(address);
    status.textContent = 'Copied ✓';
  } catch {
    status.textContent = 'Select the email address above to copy.';
  }
});
