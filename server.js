require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');

const app = express();
app.use(express.json());
app.use(cors());

// Health check route
app.get('/', (req, res) => {
  res.send('✅ Task Rotation API is running!');
});

// Define what a User looks like
const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true }
});
const User = mongoose.model('User', userSchema);

// Define what a Group looks like
const groupSchema = new mongoose.Schema({
  name: { type: String, required: true },
  joinCode: { type: String, required: true, unique: true },
  taskName: { type: String, required: true },
  members: [{
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: { type: String },
    penalties: { type: Number, default: 0 },
    isAvailable: { type: Boolean, default: true }
  }],
  currentTurnIndex: { type: Number, default: 0 },
  lastActionDate: { type: Date }
});
const Group = mongoose.model('Group', groupSchema);

// Authentication Middleware
const authenticate = (req, res, next) => {
  const token = req.headers.authorization;
  if (!token) return res.status(401).json({ error: "No token provided. Please log in." });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || "SUPER_SECRET_KEY");
    req.userId = decoded.userId;
    next();
  } catch (err) {
    res.status(401).json({ error: "Invalid token. Please log in again." });
  }
};

const validateGroupId = (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(400).json({ error: "Invalid group ID format" });
  }
  next();
};

// POST /api/register
app.post('/api/register', async (req, res) => {
  const { name, email, password } = req.body;
  
  try {
    // Explicitly check if the email is already in use before trying to save
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ error: "This email is already registered!" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    await User.create({ name, email, password: hashedPassword });
    res.json({ message: "User registered successfully!" });
  } catch (err) {
    res.status(500).json({ error: "Server error during registration" });
  }
});

// POST /api/login
app.post('/api/login', async (req, res) => {
  const { email, password } = req.body; 
  if (!email || !password) return res.status(400).json({ error: "Missing email or password" });

  const user = await User.findOne({ email });
  
  if (!user) return res.status(404).json({ error: "User not found" });

  const isPasswordCorrect = await bcrypt.compare(password, user.password);
  if (!isPasswordCorrect) return res.status(401).json({ error: "Wrong password" });

  const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET || "SUPER_SECRET_KEY", { expiresIn: '7d' }); 
  res.json({ token, userId: user._id, name: user.name });
});

// POST /api/groups/create
app.post('/api/groups/create', authenticate, async (req, res) => {
  const { name, taskName } = req.body; 
  if (!name || !taskName) return res.status(400).json({ error: "Group name and task name are required" });

  const joinCode = Math.random().toString(36).substring(2, 8).toUpperCase();
  
  const user = await User.findById(req.userId);

  const newGroup = await Group.create({
    name,
    taskName,
    joinCode,
    members: [{ userId: user._id, name: user.name, penalties: 0 }],
    currentTurnIndex: 0
  });

  res.json(newGroup);
});

// POST /api/groups/join
app.post('/api/groups/join', authenticate, async (req, res) => {
  const { joinCode } = req.body;
  if (!joinCode) return res.status(400).json({ error: "Join code is required" });

  const group = await Group.findOne({ joinCode });
  
  if (!group) return res.status(404).json({ error: "Invalid code" });

  const alreadyInGroup = group.members.find(m => m.userId.toString() === req.userId);
  if (alreadyInGroup) return res.status(400).json({ error: "You are already in this group" });

  const user = await User.findById(req.userId);
  
  group.members.push({ userId: user._id, name: user.name, penalties: 0 });
  await group.save();

  res.json(group); 
});

// GET /api/groups
app.get('/api/groups', authenticate, async (req, res) => {
  const groups = await Group.find({ "members.userId": req.userId }); 
  res.json(groups);
});

// GET /api/groups/:id
app.get('/api/groups/:id', authenticate, validateGroupId, async (req, res) => {
  const group = await Group.findById(req.params.id);
  if (!group) return res.status(404).json({ error: "Group not found" });

  const isMember = group.members.some(m => m.userId.toString() === req.userId);
  if (!isMember) return res.status(403).json({ error: "Access denied: You are not a member of this group" });

  res.json(group); 
});

// POST /api/groups/:id/action
app.post('/api/groups/:id/action', authenticate, validateGroupId, async (req, res) => {
  const { action } = req.body;
  const group = await Group.findById(req.params.id); 

  const currentMember = group.members[group.currentTurnIndex];

  if (currentMember.userId.toString() !== req.userId) {
    return res.status(403).json({ error: "It is not your turn!" });
  }

  if (group.lastActionDate) {
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    if (group.lastActionDate > oneMinuteAgo) {
      return res.status(429).json({ error: "Please wait 1 minute between actions to prevent accidental clicks!" });
    }
  }

  if (action === "done") {
    if (currentMember.penalties > 0) {
      currentMember.penalties -= 1; 
    } else {
      let nextTurn = (group.currentTurnIndex + 1) % group.members.length;
      let loopCount = 0;
      while (!group.members[nextTurn].isAvailable && loopCount < group.members.length) {
        nextTurn = (nextTurn + 1) % group.members.length;
        loopCount++;
      }
      group.currentTurnIndex = nextTurn;
    }
  } else if (action === "missed") {
    if (currentMember.penalties < 5) currentMember.penalties += 1; 
    let nextTurn = (group.currentTurnIndex + 1) % group.members.length;
    let loopCount = 0;
    while (!group.members[nextTurn].isAvailable && loopCount < group.members.length) {
      nextTurn = (nextTurn + 1) % group.members.length;
      loopCount++;
    }
    group.currentTurnIndex = nextTurn;
  }

  group.lastActionDate = new Date();
  await group.save();
  res.json(group);
});

// POST /api/groups/:id/availability
app.post('/api/groups/:id/availability', authenticate, validateGroupId, async (req, res) => {
  const group = await Group.findById(req.params.id); 
  const memberIndex = group.members.findIndex(m => m.userId.toString() === req.userId);
  
  if (memberIndex === -1) return res.status(404).json({ error: "Not in group" });

  if (memberIndex === group.currentTurnIndex && req.body.isAvailable === false) {
    return res.status(400).json({ error: "You cannot mark yourself unavailable while it's your turn!" });
  }

  group.members[memberIndex].isAvailable = req.body.isAvailable;
  await group.save();
  res.json(group);
});

// POST /api/groups/:id/leave
app.post('/api/groups/:id/leave', authenticate, validateGroupId, async (req, res) => {
  const group = await Group.findById(req.params.id);
  if (!group) return res.status(404).json({ error: "Group not found" });

  const memberIndex = group.members.findIndex(m => m.userId.toString() === req.userId);
  if (memberIndex === -1) return res.status(404).json({ error: "Not in group" });

  group.members.splice(memberIndex, 1);

  if (group.members.length === 0) {
    await Group.findByIdAndDelete(req.params.id);
    return res.json({ message: "Group deleted because it is empty" });
  }

  if (memberIndex < group.currentTurnIndex) {
    group.currentTurnIndex -= 1;
  } else if (memberIndex === group.currentTurnIndex) {
    if (group.currentTurnIndex >= group.members.length) {
      group.currentTurnIndex = 0;
    }
  }

  await group.save();
  res.json({ message: "Left group successfully" });
});

mongoose.connect(process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/task-rotation')
  .then(() => {
    console.log('Connected to MongoDB');
    const PORT = process.env.PORT || 5000;
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch(err => console.log(err));
