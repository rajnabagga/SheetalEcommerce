# E-commerce Platform – Development Guidelines

## Project Architecture
Use a monorepo architecture with:
- Next.js storefront
- Next.js admin dashboard
- Express.js backend
- PostgreSQL database
- Prisma ORM

## Development Rules

1. Always use TypeScript.
2. Follow modular architecture.
3. Write reusable React components.
4. Follow clean code principles.
5. Avoid duplicate code.
6. Use consistent naming conventions.
7. Keep business logic separate from UI components.
8. Use Zod for input validation.
9. Use Prisma for database operations.
10. Use centralized API error handling.

## Frontend Guidelines

- Use Next.js App Router.
- Use Tailwind CSS.
- Use reusable components.
- Follow responsive design.
- Follow accessibility guidelines.
- Implement proper loading and error states.
- Optimize images and performance.

## Backend Guidelines

- Follow REST API conventions.
- Validate every incoming request.
- Implement authentication and authorization.
- Never expose secrets.
- Use database transactions for critical operations.
- Implement proper logging.

## Security

- Never hardcode API credentials.
- Never expose secret keys to frontend.
- Validate all user input.
- Apply role-based access control.
- Secure payment processing.
- Protect admin APIs.

## Database

- Use Prisma migrations.
- Maintain relational integrity.
- Add indexes where appropriate.
- Use Decimal for financial calculations.
- Never modify production database schema without reviewing migrations.

## Testing

- Write tests for critical business logic.
- Test APIs.
- Test authentication and permissions.
- Test payment workflows.
- Do not claim functionality is complete without verification.

## Copilot Working Instructions

Before implementing any feature:

1. Inspect the existing project structure.
2. Read relevant documentation.
3. Understand existing database models.
4. Identify affected modules.
5. Implement the feature.
6. Run relevant tests.
7. Fix errors.
8. Update documentation.

Do not rewrite working modules unnecessarily.

Do not introduce new dependencies without a clear reason.

Never remove existing functionality without approval.