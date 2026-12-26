/**
 * What `@simplewebauthn/server` reads certificates with needs this to have run. The library imports it first itself, but
 * the server build runs it after what needs it, unless a module of its own holds it.
 */
import "reflect-metadata";
