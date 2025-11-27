const form = document.getElementById('uploadForm');

form.addEventListener('submit', async (e) => {
  e.preventDefault();

  const btnSubmit = document.getElementById('btnSubmit');
  const spinner = document.getElementById('spinner');

  // Bloquear botón y mostrar spinner
  btnSubmit.disabled = true;
  spinner.classList.replace('d-none', 'd-inline-block');
  document.getElementById('message').innerText = '';

  try {
    const formData = new FormData(form);
    const response = await fetch('/send/image', {
      method: 'POST',
      body: formData
    });

    const result = await response.json();

    if (response.ok) {
      // Éxito: mostrar modal con resultado
      document.getElementById('modalLabel').innerText = `Soy un: ${result.label}`;
      document.getElementById('modalImage').src = `/images/${result.image}`;
      console.info(result);

      const modal = new bootstrap.Modal(document.getElementById('resultModal'));
      modal.show();

      // Limpiar formulario
      form.reset();
    } else {
      // Error: mostrar toast
      console.error('Error:', result.message);
      document.getElementById('message').innerText = `Error: ${result.message}`;
      const toastEl = document.getElementById('toastError');
      const toastError = new bootstrap.Toast(toastEl);
      toastError.show();
    }
  } catch (error) {
    // Error de red o parsing
    console.error('Error:', error.message);
    document.getElementById('message').innerText = `Error: ${error.message}`;
    const toastEl = document.getElementById('toastError');
    const toastError = new bootstrap.Toast(toastEl);
    toastError.show();
  } finally {
    // Desbloquear botón y ocultar spinner
    btnSubmit.disabled = false;
    spinner.classList.replace('d-inline-block', 'd-none');
  }
});