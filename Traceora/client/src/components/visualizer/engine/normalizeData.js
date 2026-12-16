
import { detectDataStructure } from "./detectDataStructure";

export function normalizeVariables(variables = {}) {
  if (
    !variables ||
    typeof variables !== "object" ||
    Array.isArray(variables)
  ) {
    return [];
  }

  return Object.entries(variables).map(([name, value]) => {
    const type = detectDataStructure(value);

    return {
      id: name,
      name,
      type,
      value,

      elements: Array.isArray(value)
        ? value.map((item, index) => ({
            index,
            value: item,
          }))
        : [],
    };
  });
}
