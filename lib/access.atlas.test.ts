// The same tests of who can reach what, with the vectors in Atlas
process.env.VECTOR_STORE = "atlas";
require("./access.test");

export {};
