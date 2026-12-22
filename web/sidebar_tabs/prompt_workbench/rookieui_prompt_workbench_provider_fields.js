export function createProviderConfigInput({
  fieldSpec,
  fieldKey,
  providerConfig,
  idPrefix,
  onChange,
}) {
  const input = document.createElement("input");
  const isBoolean = String(fieldSpec?.value_type ?? "string") === "boolean";
  input.type = isBoolean ? "checkbox" : fieldSpec?.secret ? "password" : "text";
  input.id = `${idPrefix}-assist-config-${fieldKey}`;
  input.className = isBoolean ? "rookieui-shell__switch" : "rookieui-shell__input";
  if (isBoolean) {
    input.setAttribute("role", "switch");
  }
  input.placeholder = String(fieldSpec?.placeholder ?? "");
  if (isBoolean) {
    input.checked = providerConfig[fieldKey] === true || (
      providerConfig[fieldKey] === undefined && fieldSpec?.default === true
    );
  } else {
    input.value = String(providerConfig[fieldKey] ?? fieldSpec?.default ?? "");
  }
  input.addEventListener("change", () => {
    onChange?.(isBoolean ? input.checked : input.value);
  });
  return input;
}
