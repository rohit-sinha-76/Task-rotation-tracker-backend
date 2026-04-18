# Backend (Express + MongoDB) ⚙️

This is the brain of the Task Rotation Tracker.

## 🏗️ Why is everything in `server.js`?
If you look online, most tutorials tell you to split your backend into `/routes`, `/controllers`, and `/models`. For this project, I intentionally kept almost everything inside `server.js`. 
**Why?** Because as a student, it is much easier to understand how an API works when you can see the database connection, the authentication middleware, and the route logic all in one place. Once this file gets too big, I will refactor it, but for an MVP, simplicity is key.

## 🧠 The Coolest Logic: The Rotation Algorithm
The hardest part of this backend was figuring out how to pass the turn to the next person, especially if someone is marked as "Away" (unavailable).

If you look at the `/api/groups/:id/action` route, you'll see a `while` loop combined with a Modulo operator (`%`). 
```javascript
let nextTurn = (group.currentTurnIndex + 1) % group.members.length;
while (!group.members[nextTurn].isAvailable) {
  nextTurn = (nextTurn + 1) % group.members.length;
}
```
This guarantees the turn infinitely loops around the array, automatically skipping anyone who is out of town!

## 🔒 Security Edge Cases I Learned
While building this, I realized that "happy path" coding isn't enough. I added several security fixes:
1. **Anti-Spam Cooldown:** Added a 1-minute `lastActionDate` check to prevent people from accidentally (or maliciously) clicking "Mark as Done" 5 times in one second and skipping everyone's turns.
2. **Crash Prevention:** Added explicit checks (like `if (!email)`) to prevent `bcrypt` or Mongoose from throwing unhandled Promise rejections that would crash the entire Node server.
3. **JWT Expiry:** Tokens now expire in 7 days so users aren't logged in forever on public computers.

## 🚀 How to Run Locally
1. `npm install`
2. Create a `.env` file with `MONGO_URI` and `JWT_SECRET`
3. `node server.js` (Runs on port 5000)
