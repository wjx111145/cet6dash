const registerForm = document.getElementById('register-form');
const submitButton = document.getElementById('register-submit');
const message = document.getElementById('register-message');

function showMessage(text, field) {
  message.textContent = text;
  message.classList.remove('hidden');
  if (field) field.focus();
}

registerForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (submitButton.disabled) return;
  const { username, password, confirmation } = registerForm.elements;
  const name = username.value.trim();
  const secret = password.value.trim();
  if (!name) return showMessage('请输入用户名', username);
  if (secret.length < 3) return showMessage('密码至少需要 3 个字符', password);
  if (password.value !== confirmation.value) return showMessage('两次输入的密码不一致', confirmation);

  message.classList.add('hidden');
  submitButton.disabled = true;
  try {
    const account = await api.register(name, secret);
    api.setToken(account.token);
    registerForm.reset();
    // With storage disabled the in-memory token cannot survive a page navigation.
    if (new Api().token !== account.token) {
      showMessage('账号已创建。浏览器未能保存登录状态，请返回登录。');
      return;
    }
    location.replace('/');
  } catch (error) {
    showMessage(error.message);
    submitButton.disabled = false;
  }
});
