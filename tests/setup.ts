// Test environment: isolated database, fast hashing, no scheduler. Integration tests need a MongoDB at TEST_MONGODB_URI.
process.env.NODE_ENV = "test";
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:27018/hostel_test";
process.env.JWT_ACCESS_SECRET = "test-access-secret-0123456789-abcdefghijkl";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret-0123456789-abcdefghijkl";
process.env.BCRYPT_ROUNDS = "4";
process.env.ENABLE_SCHEDULER = "false";
process.env.LOG_REQUESTS = "false";
process.env.FRONTEND_ORIGIN = "http://localhost:3000";
process.env.UPLOAD_DIR = "./.test-uploads";
process.env.RATE_LIMIT_DISABLED = "true";
process.env.REGISTRATION_AUTO_APPROVE = "false";
