import mongoose from 'mongoose';

const connectDB = async (): Promise<typeof mongoose> => {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    throw new Error(
      'MONGODB_URI is not defined. Add it to your .env file before starting the server.'
    );
  }

  try {
    const connection = await mongoose.connect(uri, {
      maxPoolSize: 10,
    });

    const { host, port, name } = connection.connection;
    console.log(`MongoDB connected  →  ${host}:${port}/${name}`);

    return connection;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const safe = message.replace(/mongodb(\+srv)?:\/\/[^@]+@/gi, 'mongodb://<credentials>@');
    console.error(`❌ MongoDB connection failed: ${safe}`);
    throw error;
  }
};

export default connectDB;
