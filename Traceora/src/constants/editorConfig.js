
export const LANGUAGES = [
  {
    id: "javascript",
    label: "JavaScript",
    monacoLanguage: "javascript",
    judge0Id: 63,
    extension: "js",
    starterCode: `// Write your JavaScript code here

function main() {
    console.log("Hello from Traceora!");
}

main();`
  },
  {
    id: "python",
    label: "Python",
    monacoLanguage: "python",
    judge0Id: 71,
    extension: "py",
    starterCode: `# Write your Python code here

def main():
    print("Hello from Traceora!")

main()`
  },
  {
    id: "java",
    label: "Java",
    monacoLanguage: "java",
    judge0Id: 62,
    extension: "java",
    starterCode: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello from Traceora!");
    }
}`
  },
  {
    id: "cpp",
    label: "C++",
    monacoLanguage: "cpp",
    judge0Id: 54,
    extension: "cpp",
    starterCode: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello from Traceora!" << endl;
    return 0;
}`
  }
];

export const DEFAULT_LANGUAGE = "javascript";
