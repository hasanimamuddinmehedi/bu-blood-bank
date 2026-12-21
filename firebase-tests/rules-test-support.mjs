export function allowAppCheckInEmulatorRules(rules) {
  return rules.replace(
    /function appCheckValid\(\) \{\s*return request\.app_check != null\s*&& request\.app_check\.token\.app_id == '[^']+';\s*\}/,
    "function appCheckValid() { return true; }",
  );
}
