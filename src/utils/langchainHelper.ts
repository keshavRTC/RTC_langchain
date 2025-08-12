import { config } from 'dotenv';
import { ChatOpenAI } from "langchain/chat_models/openai";
import { HumanChatMessage } from "langchain/schema";

config();

const model = new ChatOpenAI({
  temperature: 0,
  openAIApiKey: process.env.OPENAI_API_KEY,
  modelName: 'gpt-4o-mini', // ya koi aur chat model
});

export async function getLocatorFromAI(prompt: string): Promise<string> {
  try {
    const response = await model.call([
      new HumanChatMessage(prompt)
    ]);
    return response.text.trim();
  } catch (error) {
    console.error('Error in OpenAI call:', error);
    return '';
  }
}
