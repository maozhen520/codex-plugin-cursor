function add(a, b) {
  return a + b;
}

function greet(name) {
  if (name == null || name === "") {
    return "Hello";
  }
  return "Hello, " + name;
}

module.exports = { add, greet };
