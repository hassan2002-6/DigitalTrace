const app = require('./app');

const PORT = Number(process.env.PORT) || 5000;
const MIN_RECOMMENDED_JWT_SECRET_LENGTH = 32;

function validateStartupConfig() {
    const jwtSecret = process.env.JWT_SECRET;

    if (typeof jwtSecret !== 'string' || !jwtSecret.trim()) {
        console.error(
            'Startup error: JWT_SECRET must be set to a non-empty value before starting the server.'
        );
        process.exit(1);
    }

    if (jwtSecret.length < MIN_RECOMMENDED_JWT_SECRET_LENGTH) {
        console.warn(
            `Startup warning: JWT_SECRET is shorter than ${MIN_RECOMMENDED_JWT_SECRET_LENGTH} characters. Use a longer random secret in production.`
        );
    }
}

validateStartupConfig();

app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
